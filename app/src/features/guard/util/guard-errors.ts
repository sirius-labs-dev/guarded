// The guard program's error codes (programs/guard/src/errors.rs) in plain language.
// A rejected transaction carries only the code; the numbers that explain it come from
// what the app sent: the signed snapshot, the quote and the user's rules.

import { formatDuration, formatPercent } from '@/features/guard/util/format'

export const GUARD_ERROR_NAMES: Record<number, string> = {
  6000: 'MintAuthorityActive',
  6001: 'FreezeAuthorityActive',
  6002: 'PermanentDelegateExtension',
  6003: 'TransferHookExtension',
  6004: 'TransferFeeExtension',
  6005: 'NonTransferableExtension',
  6006: 'PausableExtension',
  6007: 'DefaultFrozenExtension',
  6008: 'LiquidityTooLow',
  6009: 'InvalidPoolVault',
  6010: 'MissingEd25519Instruction',
  6011: 'MalformedEd25519Instruction',
  6012: 'BadAttestationFormat',
  6013: 'BadAttestationSigner',
  6014: 'AttestationMintMismatch',
  6015: 'AttestationExpired',
  6016: 'HolderConcentrationTooHigh',
  6017: 'PoolTooYoung',
  6018: 'PriceGapTooWide',
  6019: 'NothingSpent',
  6020: 'NothingReceived',
  6021: 'MissingGuardEnd',
  6022: 'GuardNotActive',
  6023: 'GuardAlreadyActive',
  6024: 'CpiNotAllowed',
  6025: 'AccountMismatch',
  6026: 'InvalidMint',
  6027: 'InvalidTokenAccount',
  6028: 'InvalidRules',
  6029: 'MathOverflow',
  6030: 'SwapBypassedPool',
  6031: 'ExitPriceTooLow',
}

export interface RejectionContext {
  symbol: string
  side: 'buy' | 'sell'
  /** From the signed snapshot. */
  top10Pct: number | null
  poolAgeSecs: number | null
  /** As the program measures it. */
  gapPct: number | null
  /** Whether that price was above CoinGecko's or below it. */
  priceAbove: boolean
  /** The user's limits. */
  maxTop10Pct: number
  minPoolAgeSecs: number
  maxPriceGapPct: number
  maxExitSlippagePct: number
  minLiquiditySol: number
}

export interface Rejection {
  /** One sentence a person understands at a glance. */
  headline: string
  /** What the program did and why. */
  detail: string
  /** Where the figure came from. */
  source: 'CoinGecko' | 'the chain' | 'both'
  /** A short name for the rule. */
  rule: string
}

const pct = (value: number | null) =>
  value === null || !Number.isFinite(value) ? 'more than allowed' : formatPercent(value)

/** Says in plain words why the guard program refused. */
export function explainRejection(code: number, c: RejectionContext): Rejection {
  switch (code) {
    case 6018:
      return {
        detail: `Your limit is ${formatPercent(c.maxPriceGapPct)}. The guard program measured what actually arrived in your wallet, compared it with the price CoinGecko reported, and undid the whole transaction.`,
        headline: `The price was ${pct(c.gapPct)} ${c.priceAbove ? 'above' : 'below'} CoinGecko's`,
        rule: 'Price gap',
        source: 'both',
      }
    case 6031:
      return {
        detail: `Your limit is ${formatPercent(c.maxExitSlippagePct)} below CoinGecko's price. The guard program measured what the sale paid and undid it.`,
        headline: `The sale paid ${pct(c.gapPct)} less than CoinGecko's price`,
        rule: 'Exit price',
        source: 'both',
      }
    case 6016:
      return {
        detail: `Your limit is ${formatPercent(c.maxTop10Pct)}. CoinGecko reported the holders; the guard program checked the signed figure on-chain and refused to start the buy.`,
        headline:
          c.top10Pct === null || c.top10Pct >= 100
            ? `Nobody knows who holds ${c.symbol}`
            : `Ten wallets hold ${formatPercent(c.top10Pct)} of ${c.symbol}`,
        rule: 'Top-10 holders',
        source: 'CoinGecko',
      }
    case 6017:
      return {
        detail: `Your rules ask for a pool that is at least ${formatDuration(c.minPoolAgeSecs)} old. CoinGecko reported when the pool was created; the guard program checked the signed figure on-chain.`,
        headline:
          c.poolAgeSecs === null
            ? 'The age of the pool is unknown'
            : `The pool is only ${formatDuration(c.poolAgeSecs)} old`,
        rule: 'Pool age',
        source: 'CoinGecko',
      }
    case 6000:
      return {
        detail: `The mint authority of ${c.symbol} is live. The guard program read the token's mint account inside the transaction and refused to start the buy.`,
        headline: 'More of this token can be created at any time',
        rule: 'Mint authority',
        source: 'the chain',
      }
    case 6001:
      return {
        detail: `The freeze authority of ${c.symbol} is live. The guard program read the token's mint account inside the transaction and refused to start the buy.`,
        headline: 'Someone can freeze this token in your wallet',
        rule: 'Freeze authority',
        source: 'the chain',
      }
    case 6002:
    case 6003:
    case 6004:
    case 6005:
    case 6006:
    case 6007:
      return {
        detail: `${c.symbol} uses a Token-2022 extension (${GUARD_ERROR_NAMES[code]}) that can block, tax or take tokens. The guard program read it from the mint account and refused to start the buy.`,
        headline: 'This token can restrict or take what you hold',
        rule: 'Token extensions',
        source: 'the chain',
      }
    case 6008:
      return {
        detail: `Your rules ask for at least ${c.minLiquiditySol} SOL in the pool. The guard program read the pool's vault inside the transaction and refused to start the buy.`,
        headline: 'The pool does not hold enough to sell back into',
        rule: 'Liquidity',
        source: 'the chain',
      }
    case 6015:
      return {
        detail:
          'A snapshot is only valid for about a minute, so that an old price can never be used. Nothing was traded. Try again and approve a little faster.',
        headline: 'The CoinGecko snapshot was too old by the time this landed',
        rule: 'Snapshot age',
        source: 'the chain',
      }
    case 6013:
      return {
        detail:
          'Your rules account names the one key whose snapshots it accepts. This snapshot was signed by another key, so the guard program refused it. Check the attestor in your rules.',
        headline: 'The CoinGecko snapshot was not signed by the key your rules trust',
        rule: 'Attestor',
        source: 'the chain',
      }
    case 6030:
      return {
        detail:
          'The pool whose liquidity was checked is not the pool the swap used, so the guard program undid the transaction.',
        headline: 'The swap went around the pool that was checked',
        rule: 'Pool binding',
        source: 'the chain',
      }
    default:
      return {
        detail: `The guard program refused the transaction with ${GUARD_ERROR_NAMES[code] ?? `error ${code}`} and undid it.`,
        headline: 'The guard program refused this transaction',
        rule: GUARD_ERROR_NAMES[code] ?? `Error ${code}`,
        source: 'the chain',
      }
  }
}

export interface InstructionFailure {
  index: number
  code: number | null
  text: string
}

/** Reads `{ InstructionError: [index, { Custom: code }] }` from a transaction error. */
export function readInstructionFailure(err: unknown): InstructionFailure | null {
  const pair = (err as { InstructionError?: unknown } | null)?.InstructionError
  if (!Array.isArray(pair) || pair.length < 2) {
    return null
  }
  const custom = (pair[1] as { Custom?: unknown } | null)?.Custom
  const code = typeof custom === 'number' || typeof custom === 'bigint' ? Number(custom) : null
  return {
    code,
    index: Number(pair[0]),
    text:
      code === null ? String(typeof pair[1] === 'string' ? pair[1] : JSON.stringify(pair[1])) : `custom error ${code}`,
  }
}
