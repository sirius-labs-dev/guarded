// The app's hand-written instruction encoders, against the bytes the program's own
// client (Anchor's, from the IDL) and the SPL libraries produce for the same inputs.

import { AccountRole, type Address, type Instruction } from '@solana/kit'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { findRulesAddress } from '../src/features/guard/data-access/guard-program'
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
  type RulesParams,
  type TradeAccounts,
  updateRulesInstruction,
} from '../src/features/guard/util/guard-instructions'

type Expected = { program: string; accounts: { address: string; signer: boolean; writable: boolean }[]; data: string }
const fixture = JSON.parse(readFileSync(new URL('./fixtures/guard-instructions.json', import.meta.url), 'utf8'))
const input = fixture.inputs as Record<string, string>
const a = (name: string) => input[name] as Address
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex')

function same(name: string, built: Instruction) {
  const expected = fixture[name] as Expected
  assert.equal(built.programAddress, expected.program, `${name}: program`)
  assert.equal(hex(built.data as Uint8Array), expected.data, `${name}: data`)
  assert.deepEqual(
    (built.accounts ?? []).map((account) => ({
      address: account.address,
      signer: account.role === AccountRole.READONLY_SIGNER || account.role === AccountRole.WRITABLE_SIGNER,
      writable: account.role === AccountRole.WRITABLE || account.role === AccountRole.WRITABLE_SIGNER,
    })),
    expected.accounts,
    `${name}: accounts`,
  )
}

const trade: TradeAccounts = {
  mint: a('mint'),
  poolBaseVault: a('poolBaseVault'),
  poolQuoteVault: a('poolQuoteVault'),
  rules: a('rules'),
  user: a('user'),
  userBase: a('userBase'),
  userQuote: a('userQuote'),
}
const params: RulesParams = {
  attestor: a('attestor'),
  maxExitSlippageBps: 1500,
  maxPriceDeviationBps: 500,
  maxTop10Bps: 5000,
  minLiquidity: 50_000_000_000n,
  minPoolAgeSecs: 259_200,
  quoteMint: a('quoteMint'),
}

test('addresses are derived like the programs derive them', async () => {
  assert.equal(await findRulesAddress(a('user')), a('rules'))
  assert.equal(await findTokenAccount(a('user'), a('mint')), a('userBase'))
  assert.equal(await findTokenAccount(a('user'), a('quoteMint')), a('userQuote'))
})

test('guard instructions match the program client byte for byte', () => {
  same('initRules', initRulesInstruction({ params, rules: a('rules'), user: a('user') }))
  same('updateRules', updateRulesInstruction({ params, rules: a('rules'), user: a('user') }))
  same('guardBegin', guardBeginInstruction(trade))
  same('guardEnd', guardEndInstruction(trade))
  same('exitBegin', exitBeginInstruction(trade))
  same('exitEnd', exitEndInstruction(trade))
})

test('the Ed25519, token-account and demo-swap instructions match their reference encoders', async () => {
  const { getAddressEncoder } = await import('@solana/kit')
  same(
    'ed25519',
    ed25519VerifyInstruction({
      message: Buffer.from(input.message, 'hex'),
      publicKey: new Uint8Array(getAddressEncoder().encode(a('attestor'))),
      signature: Buffer.from(input.signature, 'hex'),
    }),
  )
  same(
    'createTokenAccount',
    createTokenAccountInstruction({ account: a('userBase'), mint: a('mint'), owner: a('user'), payer: a('user') }),
  )
  const swap = {
    accounts: trade,
    creator: a('creator'),
    pool: a('pool'),
    program: fixture.swapBuy.program as Address,
    quoteMint: a('quoteMint'),
  }
  same(
    'swapBuy',
    demoSwapInstruction({
      ...swap,
      amountIn: 100_000_000n,
      direction: 'buy',
      priceDen: 293_489_995n,
      priceNum: 100_000_000n,
    }),
  )
  same(
    'swapSell',
    demoSwapInstruction({
      ...swap,
      amountIn: 146_744_997n,
      direction: 'sell',
      priceDen: 146_744_997n,
      priceNum: 49_788_000n,
    }),
  )
})
