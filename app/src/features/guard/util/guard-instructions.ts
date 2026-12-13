// The instructions of a guarded transaction, built by hand so that what the wallet is
// asked to sign is exactly what this file says. Layouts follow programs/guard (the IDL)
// and programs/demo-swap.
//
// A guarded buy is:   [setup] · Ed25519 verify · guard_begin · swap · guard_end
// A guarded exit is:  Ed25519 verify · exit_begin · swap · exit_end

import {
  AccountRole,
  type Address,
  address,
  getAddressEncoder,
  getProgramDerivedAddress,
  type Instruction,
} from '@solana/kit'

import { GUARD_PROGRAM } from '@/features/guard/data-access/guard-program'
import type { OnChainLimits } from '@/features/guard/data-access/rules'

export const SYSTEM_PROGRAM = address('11111111111111111111111111111111')
export const TOKEN_PROGRAM = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')
export const ASSOCIATED_TOKEN_PROGRAM = address('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL')
export const ED25519_PROGRAM = address('Ed25519SigVerify111111111111111111111111111')
export const INSTRUCTIONS_SYSVAR = address('Sysvar1nstructions1111111111111111111111111')

const DISCRIMINATOR = {
  exitBegin: [90, 169, 229, 58, 80, 171, 93, 212],
  exitEnd: [83, 139, 231, 223, 206, 0, 124, 121],
  guardBegin: [254, 107, 73, 116, 140, 164, 146, 127],
  guardEnd: [78, 80, 233, 108, 60, 231, 188, 116],
  initRules: [21, 127, 246, 37, 36, 140, 232, 50],
  updateRules: [9, 156, 238, 50, 25, 101, 141, 28],
} as const

const readonly = (key: Address) => ({ address: key, role: AccountRole.READONLY })
const writable = (key: Address) => ({ address: key, role: AccountRole.WRITABLE })
const signer = (key: Address) => ({ address: key, role: AccountRole.READONLY_SIGNER })
const payer = (key: Address) => ({ address: key, role: AccountRole.WRITABLE_SIGNER })

/** The token account a wallet holds a token in (its associated token account). */
export async function findTokenAccount(
  owner: Address,
  mint: Address,
  tokenProgram: Address = TOKEN_PROGRAM,
): Promise<Address> {
  const encoder = getAddressEncoder()
  const [account] = await getProgramDerivedAddress({
    programAddress: ASSOCIATED_TOKEN_PROGRAM,
    seeds: [encoder.encode(owner), encoder.encode(tokenProgram), encoder.encode(mint)],
  })
  return account
}

/** Creates the wallet's token account for `mint` when it does not exist yet. */
export function createTokenAccountInstruction(input: {
  payer: Address
  account: Address
  owner: Address
  mint: Address
  tokenProgram?: Address
}): Instruction {
  return {
    accounts: [
      payer(input.payer),
      writable(input.account),
      readonly(input.owner),
      readonly(input.mint),
      readonly(SYSTEM_PROGRAM),
      readonly(input.tokenProgram ?? TOKEN_PROGRAM),
    ],
    data: Uint8Array.of(1), // CreateIdempotent
    programAddress: ASSOCIATED_TOKEN_PROGRAM,
  }
}

/**
 * The Ed25519 program checks `signature` over `message` by `publicKey`. The guard program
 * then reads this instruction to learn who signed the CoinGecko snapshot.
 */
export function ed25519VerifyInstruction(input: {
  publicKey: Uint8Array
  signature: Uint8Array
  message: Uint8Array
}): Instruction {
  if (input.publicKey.length !== 32 || input.signature.length !== 64) {
    throw new Error('An Ed25519 key is 32 bytes and a signature 64 bytes.')
  }
  const HEADER = 16
  const publicKeyOffset = HEADER
  const signatureOffset = publicKeyOffset + 32
  const messageOffset = signatureOffset + 64
  const data = new Uint8Array(messageOffset + input.message.length)
  const view = new DataView(data.buffer)
  const THIS_INSTRUCTION = 0xffff
  data[0] = 1 // one signature
  view.setUint16(2, signatureOffset, true)
  view.setUint16(4, THIS_INSTRUCTION, true)
  view.setUint16(6, publicKeyOffset, true)
  view.setUint16(8, THIS_INSTRUCTION, true)
  view.setUint16(10, messageOffset, true)
  view.setUint16(12, input.message.length, true)
  view.setUint16(14, THIS_INSTRUCTION, true)
  data.set(input.publicKey, publicKeyOffset)
  data.set(input.signature, signatureOffset)
  data.set(input.message, messageOffset)
  return { accounts: [], data, programAddress: ED25519_PROGRAM }
}

export interface RulesParams extends OnChainLimits {
  /** The only key whose CoinGecko snapshots this wallet's guard accepts. */
  attestor: Address
  /** The token buys are paid in: SOL on mainnet, demo SOL in judge mode. */
  quoteMint: Address
}

function encodeRulesParams(discriminator: readonly number[], params: RulesParams): Uint8Array {
  const encoder = getAddressEncoder()
  const data = new Uint8Array(8 + 32 + 32 + 8 + 4 + 2 + 2 + 2)
  const view = new DataView(data.buffer)
  data.set(discriminator, 0)
  data.set(encoder.encode(params.attestor), 8)
  data.set(encoder.encode(params.quoteMint), 40)
  view.setBigUint64(72, params.minLiquidity, true)
  view.setUint32(80, params.minPoolAgeSecs, true)
  view.setUint16(84, params.maxTop10Bps, true)
  view.setUint16(86, params.maxPriceDeviationBps, true)
  view.setUint16(88, params.maxExitSlippageBps, true)
  return data
}

export function initRulesInstruction(input: { user: Address; rules: Address; params: RulesParams }): Instruction {
  return {
    accounts: [payer(input.user), writable(input.rules), readonly(SYSTEM_PROGRAM)],
    data: encodeRulesParams(DISCRIMINATOR.initRules, input.params),
    programAddress: GUARD_PROGRAM,
  }
}

export function updateRulesInstruction(input: { user: Address; rules: Address; params: RulesParams }): Instruction {
  return {
    accounts: [signer(input.user), writable(input.rules)],
    data: encodeRulesParams(DISCRIMINATOR.updateRules, input.params),
    programAddress: GUARD_PROGRAM,
  }
}

export interface TradeAccounts {
  user: Address
  rules: Address
  /** The token being bought or sold. */
  mint: Address
  poolBaseVault: Address
  poolQuoteVault: Address
  /** The wallet's account of the token. */
  userBase: Address
  /** The wallet's account of the quote token. */
  userQuote: Address
}

/** Buy, step 1: every pre-trade check. It must directly follow the Ed25519 instruction. */
export function guardBeginInstruction(a: TradeAccounts): Instruction {
  return {
    accounts: [
      signer(a.user),
      writable(a.rules),
      readonly(a.mint),
      readonly(a.poolBaseVault),
      readonly(a.poolQuoteVault),
      readonly(a.userBase),
      readonly(a.userQuote),
      readonly(INSTRUCTIONS_SYSVAR),
    ],
    data: Uint8Array.from(DISCRIMINATOR.guardBegin),
    programAddress: GUARD_PROGRAM,
  }
}

/** Buy, step 2: compares what arrived with the attested CoinGecko price. */
export function guardEndInstruction(a: TradeAccounts): Instruction {
  return {
    accounts: [
      writable(a.rules),
      readonly(a.userBase),
      readonly(a.userQuote),
      readonly(a.poolBaseVault),
      readonly(a.poolQuoteVault),
    ],
    data: Uint8Array.from(DISCRIMINATOR.guardEnd),
    programAddress: GUARD_PROGRAM,
  }
}

export function exitBeginInstruction(a: Pick<TradeAccounts, 'user' | 'rules' | 'userBase' | 'userQuote'>): Instruction {
  return {
    accounts: [
      signer(a.user),
      writable(a.rules),
      readonly(a.userBase),
      readonly(a.userQuote),
      readonly(INSTRUCTIONS_SYSVAR),
    ],
    data: Uint8Array.from(DISCRIMINATOR.exitBegin),
    programAddress: GUARD_PROGRAM,
  }
}

export function exitEndInstruction(a: Pick<TradeAccounts, 'rules' | 'userBase' | 'userQuote'>): Instruction {
  return {
    accounts: [writable(a.rules), readonly(a.userBase), readonly(a.userQuote)],
    data: Uint8Array.from(DISCRIMINATOR.exitEnd),
    programAddress: GUARD_PROGRAM,
  }
}

export type SwapDirection = 'buy' | 'sell'

/**
 * Judge mode only: the swap leg on devnet, where Jupiter's pools do not exist. The demo
 * pool fills at the stated price: `priceNum` quote units trade for `priceDen` token units.
 */
export function demoSwapInstruction(input: {
  program: Address
  /** The key that created the demo pool; part of the pool's address. */
  creator: Address
  pool: Address
  quoteMint: Address
  baseTokenProgram?: Address
  quoteTokenProgram?: Address
  direction: SwapDirection
  amountIn: bigint
  priceNum: bigint
  priceDen: bigint
  accounts: TradeAccounts
}): Instruction {
  const a = input.accounts
  const data = new Uint8Array(26)
  const view = new DataView(data.buffer)
  data[0] = 0 // swap
  data[1] = input.direction === 'buy' ? 0 : 1
  view.setBigUint64(2, input.amountIn, true)
  view.setBigUint64(10, input.priceNum, true)
  view.setBigUint64(18, input.priceDen, true)
  return {
    accounts: [
      signer(a.user),
      readonly(input.creator),
      readonly(input.pool),
      readonly(a.mint),
      readonly(input.quoteMint),
      writable(a.poolBaseVault),
      writable(a.poolQuoteVault),
      writable(a.userBase),
      writable(a.userQuote),
      readonly(input.baseTokenProgram ?? TOKEN_PROGRAM),
      readonly(input.quoteTokenProgram ?? TOKEN_PROGRAM),
    ],
    data,
    programAddress: input.program,
  }
}
