// A guarded trade in judge mode, from the fresh CoinGecko snapshot to what the chain did
// with the transaction.
//
// prepareTrade  reads the wallet's accounts, takes the signed snapshot and the quote
//               from the backend, and builds the instructions. Nothing is signed yet,
//               so the screen can show the price gap first.
// sendTrade     asks the wallet to sign (Mobile Wallet Adapter), sends the transaction
//               and reports the outcome, including the program's error when the guard
//               rejected it.
//
// The transaction is sent without the RPC's pre-check. A rejected buy therefore lands
// on-chain, where anyone can look at it in an explorer: the rejection is a fact of the
// chain, not something this app says. The cost is the network fee.

import {
  type Address,
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  getAddressEncoder,
  getBase64EncodedWireTransaction,
  getBase64Encoder,
  getSignatureFromTransaction,
  getTransactionCodec,
  type Instruction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Signature,
} from '@solana/kit'
import type { useMobileWallet } from '@wallet-ui/react-native-kit'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import { decodeRulesAccount, findRulesAddress, GUARD_PROGRAM } from '@/features/guard/data-access/guard-program'
import {
  type Attestation,
  fetchAttestation,
  fetchQuote,
  type Quote,
  type ReadyRegistry,
  type Scenario,
  type Side,
} from '@/features/guard/data-access/judge'
import { type Rules, rulesFromAccount, rulesToOnChain } from '@/features/guard/data-access/rules'
import { GUARD_ERROR_NAMES, readInstructionFailure } from '@/features/guard/util/guard-errors'
import {
  createTokenAccountInstruction,
  demoSwapInstruction,
  ed25519VerifyInstruction,
  exitBeginInstruction,
  exitEndInstruction,
  findTokenAccount,
  guardBeginInstruction,
  guardEndInstruction,
  initRulesInstruction,
  type TradeAccounts,
} from '@/features/guard/util/guard-instructions'
import { paysMore, priceGapPct } from '@/features/guard/util/price-gap'

export type TradeStage = 'preparing' | 'wallet' | 'sending' | 'confirming'

export type TradeProblemKind = 'needs-funds' | 'rules-mismatch' | 'not-ready' | 'expired' | 'other'

/** Something that stops a trade before it reaches the chain, with a sentence for the user. */
export class TradeProblem extends Error {
  constructor(
    public kind: TradeProblemKind,
    message: string,
  ) {
    super(message)
  }
}

export interface Step {
  /** What this instruction does, in a few words. */
  label: string
  /** The guard program's own steps are marked, to show where a rejection came from. */
  guard: 'begin' | 'end' | null
  instruction: Instruction
}

export interface PreparedTrade {
  side: Side
  scenario: Scenario
  registry: ReadyRegistry
  user: Address
  amountIn: bigint
  attestation: Attestation
  quote: Quote
  /** The gap guard_end (or exit_end) will measure, in percent. */
  gapPct: number
  /** The limits the chain will apply: the wallet's rules account, or the defaults it is about to be created with. */
  limits: Rules
  rulesExist: boolean
  steps: Step[]
  preparedAt: number
}

export interface TradeOutcome {
  at: number
  side: Side
  /** passed: the chain accepted it. rejected: the guard program undid it. failed: it failed for another reason. */
  status: 'passed' | 'rejected' | 'failed'
  signature: string
  scenarioId: string
  /** The real token; the trade itself used its devnet mirror. */
  mint: string
  mirrorMint: string
  symbol: string
  decimals: number
  quoteSymbol: string
  /** Smallest units, as text. For a rejected trade: what would have moved. */
  amountIn: string
  amountOut: string
  feeLamports: number | null
  error: {
    code: number | null
    name: string
    /** Which step of the transaction failed. */
    step: string
    guard: 'begin' | 'end' | null
  } | null
  gapPct: number
  /** Whether the price was above CoinGecko's (more quote per token) or below it. */
  priceAbove: boolean
  quoteSource: Quote['source']
  skewBps: number
  attested: { top10Bps: number; poolCreatedAt: number; priceSol: number }
  limits: Rules
}

const MIN_FEE_LAMPORTS = 2_000_000n
const base64 = getBase64Encoder()
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function retry<T>(call: () => Promise<T>, attempts = 5): Promise<T> {
  let last: unknown
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await call()
    } catch (error) {
      last = error
      await sleep(500 * (attempt + 1))
    }
  }
  throw last
}

const tokenAmount = (data: Uint8Array | null) =>
  data && data.length >= 72 ? new DataView(data.buffer, data.byteOffset, data.byteLength).getBigUint64(64, true) : null

export async function prepareTrade(input: {
  client: SolanaClient
  user: Address
  registry: ReadyRegistry
  scenario: Scenario
  side: Side
  amountIn: bigint
  /** Used when the wallet has no rules account yet. */
  defaultRules: Rules
}): Promise<PreparedTrade> {
  const { client, registry, scenario, side, user } = input
  const mint = address(scenario.mirrorMint)
  const quoteMint = address(registry.quote.mint)
  const baseTokenProgram = address(scenario.mirrorTokenProgram)
  const [rules, userBase, userQuote] = await Promise.all([
    findRulesAddress(user),
    findTokenAccount(user, mint, baseTokenProgram),
    findTokenAccount(user, quoteMint),
  ])

  const [attestation, quote, accounts] = await Promise.all([
    fetchAttestation(scenario.id),
    fetchQuote({ amount: input.amountIn, scenario: scenario.id, side }),
    client.rpc
      .getMultipleAccounts([user, rules, userBase, userQuote], { commitment: 'confirmed', encoding: 'base64' })
      .send(),
  ])
  const [wallet, rulesInfo, baseInfo, quoteInfo] = accounts.value
  const bytes = (info: (typeof accounts.value)[number]) => (info ? new Uint8Array(base64.encode(info.data[0])) : null)

  // The snapshot must be the one this trade needs, whatever the backend sent.
  if (attestation.attestor !== registry.attestor || attestation.mint !== scenario.mirrorMint) {
    throw new TradeProblem('other', 'The backend sent a snapshot for a different token or signer. Nothing was signed.')
  }

  const rulesAccount = rulesInfo ? decodeRulesAccount(bytes(rulesInfo)!) : null
  if (rulesAccount && (rulesAccount.attestor !== registry.attestor || rulesAccount.quoteMint !== registry.quote.mint)) {
    throw new TradeProblem(
      'rules-mismatch',
      'Your rules account trusts a different attestor or quote token than judge mode uses. Open the Rules tab and save your rules again.',
    )
  }
  if ((wallet?.lamports ?? 0n) < MIN_FEE_LAMPORTS) {
    throw new TradeProblem('needs-funds', 'This wallet has no devnet SOL for the network fee. Get test funds first.')
  }
  const quoteBalance = tokenAmount(bytes(quoteInfo))
  const baseBalance = tokenAmount(bytes(baseInfo))
  if (side === 'buy' && (quoteBalance === null || quoteBalance < input.amountIn)) {
    throw new TradeProblem(
      'needs-funds',
      `This wallet does not hold enough ${registry.quote.symbol}. Get test funds first.`,
    )
  }
  if (side === 'sell' && (baseBalance === null || baseBalance < input.amountIn)) {
    throw new TradeProblem('other', `This wallet does not hold that much ${scenario.symbol}.`)
  }

  const limits = rulesAccount ? rulesFromAccount(rulesAccount) : input.defaultRules
  const trade: TradeAccounts = {
    mint,
    poolBaseVault: address(scenario.poolBaseVault),
    poolQuoteVault: address(scenario.poolQuoteVault),
    rules,
    user,
    userBase,
    userQuote,
  }
  const steps: Step[] = []
  if (!baseInfo) {
    steps.push({
      guard: null,
      instruction: createTokenAccountInstruction({
        account: userBase,
        mint,
        owner: user,
        payer: user,
        tokenProgram: baseTokenProgram,
      }),
      label: `Open your ${scenario.symbol} account`,
    })
  }
  if (!rulesAccount) {
    steps.push({
      guard: null,
      instruction: initRulesInstruction({
        params: { ...rulesToOnChain(limits), attestor: address(registry.attestor), quoteMint },
        rules,
        user,
      }),
      label: 'Create your rules account on-chain',
    })
  }
  steps.push({
    guard: null,
    instruction: ed25519VerifyInstruction({
      message: new Uint8Array(base64.encode(attestation.message)),
      publicKey: new Uint8Array(getAddressEncoder().encode(address(attestation.attestor))),
      signature: new Uint8Array(base64.encode(attestation.signature)),
    }),
    label: 'Verify the signed CoinGecko snapshot',
  })
  const swap = demoSwapInstruction({
    accounts: trade,
    amountIn: input.amountIn,
    baseTokenProgram,
    creator: address(registry.operator),
    direction: side,
    pool: address(scenario.pool),
    priceDen: BigInt(quote.priceDen),
    priceNum: BigInt(quote.priceNum),
    program: address(registry.demoSwapProgram),
    quoteMint,
  })
  if (side === 'buy') {
    steps.push(
      { guard: 'begin', instruction: guardBeginInstruction(trade), label: 'guard_begin: check your rules' },
      { guard: null, instruction: swap, label: 'Swap on the devnet demo pool' },
      { guard: 'end', instruction: guardEndInstruction(trade), label: 'guard_end: check the price you got' },
    )
  } else {
    steps.push(
      { guard: 'begin', instruction: exitBeginInstruction(trade), label: 'exit_begin: record your balances' },
      { guard: null, instruction: swap, label: 'Swap on the devnet demo pool' },
      { guard: 'end', instruction: exitEndInstruction(trade), label: 'exit_end: check the price you got' },
    )
  }

  return {
    amountIn: input.amountIn,
    attestation,
    gapPct: priceGapPct(
      { den: BigInt(quote.priceDen), num: BigInt(quote.priceNum) },
      { den: BigInt(attestation.fields.priceDen), num: BigInt(attestation.fields.priceNum) },
    ),
    limits,
    preparedAt: Date.now(),
    quote,
    registry,
    rulesExist: !!rulesAccount,
    scenario,
    side,
    steps,
    user,
  }
}

export async function sendTrade(
  prepared: PreparedTrade,
  wallet: {
    client: SolanaClient
    signTransactions: ReturnType<typeof useMobileWallet>['signTransactions']
    onStage?: (stage: TradeStage) => void
  },
): Promise<TradeOutcome> {
  const { client } = wallet
  const stage = wallet.onStage ?? (() => {})

  const { value: latest } = await retry(() => client.rpc.getLatestBlockhash({ commitment: 'confirmed' }).send(), 3)
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(prepared.user, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(latest, m),
    (m) =>
      appendTransactionMessageInstructions(
        prepared.steps.map((step) => step.instruction),
        m,
      ),
  )
  const transaction = compileTransaction(message)

  stage('wallet')
  const signedByWallet = await wallet.signTransactions(transaction)
  const codec = getTransactionCodec()
  const signed = codec.decode(codec.encode(signedByWallet))
  const signature = getSignatureFromTransaction(signed)
  const wire = getBase64EncodedWireTransaction(signed)

  // From here on the wallet has signed. A network hiccup must not lose the transaction:
  // sending the same signed bytes again is harmless, so every call is retried.
  stage('sending')
  const submit = () =>
    client.rpc
      .sendTransaction(wire, {
        encoding: 'base64',
        maxRetries: 3n,
        preflightCommitment: 'confirmed',
        skipPreflight: true,
      })
      .send()
  try {
    await retry(submit)
  } catch (error) {
    throw new TradeProblem(
      'other',
      `The wallet signed, but devnet could not be reached, so nothing was sent or traded. (${error instanceof Error ? error.message : String(error)})`,
    )
  }

  stage('confirming')
  let err: unknown = null
  let confirmed = false
  let expired = false
  for (let attempt = 0; attempt < 75 && !confirmed && !expired; attempt++) {
    await sleep(attempt < 5 ? 800 : 1200)
    try {
      const status = (await client.rpc.getSignatureStatuses([signature as Signature]).send()).value[0]
      if (status && (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized')) {
        confirmed = true
        err = status.err
      } else if (attempt % 5 === 4) {
        const height = await client.rpc.getBlockHeight({ commitment: 'confirmed' }).send()
        if (height > latest.lastValidBlockHeight) {
          expired = true
        } else {
          // The public devnet RPC sometimes drops a transaction.
          await submit().catch(() => undefined)
        }
      }
    } catch {
      // Not reachable right now: keep asking.
    }
  }
  if (!confirmed) {
    throw new TradeProblem(
      'expired',
      expired
        ? 'Devnet never took the transaction and it has expired. Nothing was traded. Try again.'
        : `Devnet could not be asked what happened to the transaction. It may still have landed: look up ${signature.slice(0, 8)}… in your wallet's history before trying again.`,
    )
  }

  // What actually moved, and the fee, from the transaction itself.
  let feeLamports: number | null = null
  let received: bigint | null = null
  const outMint = prepared.side === 'buy' ? prepared.scenario.mirrorMint : prepared.registry.quote.mint
  for (let attempt = 0; attempt < 6; attempt++) {
    const result = await client.rpc
      .getTransaction(signature as Signature, {
        commitment: 'confirmed',
        encoding: 'json',
        maxSupportedTransactionVersion: 0,
      })
      .send()
      .catch(() => null)
    if (result?.meta) {
      feeLamports = Number(result.meta.fee)
      const balance = (list: typeof result.meta.postTokenBalances) =>
        BigInt(
          list?.find((entry) => entry.mint === outMint && entry.owner === prepared.user)?.uiTokenAmount.amount ?? '0',
        )
      received = balance(result.meta.postTokenBalances) - balance(result.meta.preTokenBalances)
      break
    }
    await sleep(1000)
  }

  const failure = err ? readInstructionFailure(err) : null
  const failedStep = failure ? prepared.steps[failure.index] : undefined
  const guardRule =
    !!failure &&
    failure.code !== null &&
    failedStep?.instruction.programAddress === GUARD_PROGRAM &&
    failure.code in GUARD_ERROR_NAMES
  const { attestation, quote, scenario } = prepared

  return {
    amountIn: prepared.amountIn.toString(),
    amountOut: !err && received !== null && received > 0n ? received.toString() : quote.outAmount,
    at: Date.now(),
    attested: {
      poolCreatedAt: attestation.fields.poolCreatedAt,
      priceSol: attestation.fields.priceSol,
      top10Bps: attestation.fields.top10Bps,
    },
    decimals: scenario.decimals,
    error: err
      ? {
          code: failure?.code ?? null,
          guard: failedStep?.guard ?? null,
          name: guardRule
            ? GUARD_ERROR_NAMES[failure!.code!]
            : (failure?.text ?? JSON.stringify(err, (_, v) => (typeof v === 'bigint' ? Number(v) : v))),
          step: failedStep?.label ?? 'the transaction',
        }
      : null,
    feeLamports,
    gapPct: prepared.gapPct,
    limits: prepared.limits,
    priceAbove: paysMore(
      { den: BigInt(quote.priceDen), num: BigInt(quote.priceNum) },
      { den: BigInt(attestation.fields.priceDen), num: BigInt(attestation.fields.priceNum) },
    ),
    mint: scenario.realMint,
    mirrorMint: scenario.mirrorMint,
    quoteSource: quote.source,
    quoteSymbol: prepared.registry.quote.symbol,
    scenarioId: scenario.id,
    side: prepared.side,
    signature,
    skewBps: quote.skewBps,
    status: !err ? 'passed' : guardRule ? 'rejected' : 'failed',
    symbol: scenario.symbol,
  }
}
