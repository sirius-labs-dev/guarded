// The parts of a guarded trade that need no device:  npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { TradeOutcome } from '../src/features/guard/data-access/trade'
import { DEFAULT_RULES } from '../src/features/guard/data-access/rules'
import {
  explainRejection,
  GUARD_ERROR_NAMES,
  readInstructionFailure,
  type RejectionContext,
} from '../src/features/guard/util/guard-errors'
import { holdingsFrom } from '../src/features/guard/util/holdings'
import { paysMore, priceGapFromPrices, priceGapPct } from '../src/features/guard/util/price-gap'

test('the price gap is the one guard_end measures', () => {
  const attested = { den: 1_000_000n, num: 2_500n } // 2500 lamports per token
  assert.equal(priceGapPct({ den: 1_000_000n, num: 2_500n }, attested), 0)
  // 30% worse fill: the same lamports buy 1/1.3 of the tokens.
  const skewed = { den: 769_230n, num: 2_500n }
  assert.ok(Math.abs(priceGapPct(skewed, attested) - 30) < 0.01)
  assert.equal(paysMore(skewed, attested), true)
  // A better price is a gap too: the program checks both directions on a buy.
  const cheaper = { den: 1_100_000n, num: 2_500n }
  assert.ok(Math.abs(priceGapPct(cheaper, attested) - 9.09) < 0.01)
  assert.equal(paysMore(cheaper, attested), false)
  // Fractions with different units compare by cross-multiplying, as on-chain.
  assert.equal(priceGapPct({ den: 400n, num: 1n }, attested), 0)
  assert.equal(priceGapPct(attested, { den: 1n, num: 0n }), Number.POSITIVE_INFINITY)
  assert.ok(Math.abs(priceGapFromPrices(1.05, 1) - 5) < 1e-9)
  assert.equal(priceGapFromPrices(1, 0), Number.POSITIVE_INFINITY)
})

test("a failed transaction's error names the instruction and the program's code", () => {
  assert.deepEqual(readInstructionFailure({ InstructionError: [3, { Custom: 6018 }] }), {
    code: 6018,
    index: 3,
    text: 'custom error 6018',
  })
  // The RPC client hands numbers over as bigint.
  assert.equal(readInstructionFailure({ InstructionError: [1n, { Custom: 6000n }] })?.code, 6000)
  assert.deepEqual(readInstructionFailure({ InstructionError: [2, 'ProgramFailedToComplete'] }), {
    code: null,
    index: 2,
    text: 'ProgramFailedToComplete',
  })
  assert.equal(readInstructionFailure('BlockhashNotFound'), null)
  assert.equal(readInstructionFailure(null), null)
})

const CONTEXT: RejectionContext = {
  gapPct: 30.1,
  maxExitSlippagePct: 15,
  maxPriceGapPct: 5,
  maxTop10Pct: 50,
  minLiquiditySol: 50,
  minPoolAgeSecs: 3 * 86_400,
  poolAgeSecs: 3_600,
  priceAbove: true,
  side: 'buy',
  symbol: 'CATE',
  top10Pct: 80.8,
}

test('every rejection is explained with the real figure and the limit', () => {
  const gap = explainRejection(6018, CONTEXT)
  assert.match(gap.headline, /30\.1% above CoinGecko/)
  assert.match(explainRejection(6018, { ...CONTEXT, priceAbove: false }).headline, /below CoinGecko/)
  assert.match(gap.detail, /5%/)
  assert.equal(gap.source, 'both')

  const holders = explainRejection(6016, CONTEXT)
  assert.match(holders.headline, /80\.8%/)
  assert.match(holders.detail, /50%/)
  assert.equal(holders.source, 'CoinGecko')
  // An unknown share is attested as 100% and must not be shown as a measurement.
  assert.match(explainRejection(6016, { ...CONTEXT, top10Pct: 100 }).headline, /Nobody knows/)

  assert.match(explainRejection(6017, CONTEXT).headline, /1 hour/)
  assert.match(explainRejection(6017, { ...CONTEXT, poolAgeSecs: null }).headline, /unknown/)
  assert.equal(explainRejection(6000, CONTEXT).source, 'the chain')
  assert.match(explainRejection(6008, CONTEXT).detail, /50 SOL/)
  assert.match(explainRejection(6031, { ...CONTEXT, side: 'sell' }).detail, /15%/)

  // No code is left without words, and none of them leaks "undefined".
  for (const code of Object.keys(GUARD_ERROR_NAMES).map(Number)) {
    const text = explainRejection(code, CONTEXT)
    assert.ok(text.headline.length > 10 && text.detail.length > 20, String(code))
    assert.doesNotMatch(`${text.headline} ${text.detail} ${text.rule}`, /undefined|NaN/, String(code))
  }
  assert.match(explainRejection(7000, CONTEXT).detail, /error 7000/)
})

function outcome(part: Partial<TradeOutcome>): TradeOutcome {
  return {
    amountIn: '100000000',
    amountOut: '293000000',
    at: 0,
    attested: { poolCreatedAt: 0, priceSol: 0, top10Bps: 0 },
    decimals: 6,
    error: null,
    feeLamports: 5000,
    gapPct: 0.5,
    limits: DEFAULT_RULES,
    priceAbove: false,
    mint: 'real',
    mirrorMint: 'mirror',
    quoteSource: 'jupiter',
    quoteSymbol: 'dSOL',
    scenarioId: 'healthy',
    side: 'buy',
    signature: 'sig',
    skewBps: 0,
    status: 'passed',
    symbol: 'TROLL',
    ...part,
  }
}

test('holdings add up the trades that passed, and only those', () => {
  const history = [
    // newest first, as stored
    outcome({ amountIn: '293000000', amountOut: '99000000', side: 'sell', signature: 'c' }),
    outcome({ signature: 'b', status: 'rejected' }),
    outcome({ signature: 'a' }),
  ]
  assert.deepEqual(holdingsFrom(history), [])
  assert.deepEqual(holdingsFrom(history.slice(1)), [
    { amount: '293000000', decimals: 6, mint: 'real', mirrorMint: 'mirror', scenarioId: 'healthy', symbol: 'TROLL' },
  ])
  assert.deepEqual(holdingsFrom([outcome({ mirrorMint: 'other', signature: 'x', status: 'failed' })]), [])
  // An exit can sell more than this device saw being bought. What is bought after it is held again.
  const afterBigExit = [
    outcome({ amountOut: '288000000', signature: 'e' }),
    outcome({ amountIn: '1158000000', amountOut: '400000000', side: 'sell', signature: 'd' }),
    outcome({ signature: 'a' }),
  ]
  assert.equal(holdingsFrom(afterBigExit)[0]?.amount, '288000000')
})

test('the rules screen offers presets, and keeps a value saved from elsewhere', async () => {
  const { optionsFor, RULE_FIELDS, sameRules } = await import('../src/features/guard/util/rule-options')
  const gap = RULE_FIELDS.find((field) => field.key === 'maxPriceGapPct')!
  assert.deepEqual(optionsFor(gap, 5), [1, 3, 5, 10])
  assert.deepEqual(optionsFor(gap, 7.5), [1, 3, 5, 7.5, 10])
  assert.equal(gap.label(7.5), '7.5%')
  // Every default is one of the presets, so a new account shows a selected choice everywhere.
  for (const field of RULE_FIELDS) {
    assert.ok(field.presets.includes(DEFAULT_RULES[field.key]), field.key)
    assert.ok(field.label(DEFAULT_RULES[field.key]).length > 0)
  }
  assert.equal(RULE_FIELDS.length, Object.keys(DEFAULT_RULES).length)
  assert.equal(sameRules(DEFAULT_RULES, { ...DEFAULT_RULES }), true)
  assert.equal(sameRules(DEFAULT_RULES, { ...DEFAULT_RULES, maxTop10Pct: 30 }), false)
})
