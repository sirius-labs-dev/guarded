// Pure logic of the app, run with Node:  npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DEFAULT_RULES, rulesFromAccount, rulesToOnChain } from '../src/features/guard/data-access/rules'
import type { ReportFacts } from '../src/features/guard/data-access/report-types'
import { evaluateRules } from '../src/features/guard/util/evaluate-rules'
import { formatDuration, formatSmall, formatSol, formatUsd } from '../src/features/guard/util/format'
import { parseTokenInput } from '../src/features/guard/util/parse-token-input'

const MINT = '8Jx8AAHj86wbQgUTjGuj6GTTL5Ps3cqxKRTvpaJApump'
const POOL = 'DRAf8QxQY86h7yeHdo9GytXAF6GoTTT8oZjknwXV6dCS'
const WSOL = 'So11111111111111111111111111111111111111112'

test('a token address is found in whatever was pasted, scanned or shared', () => {
  assert.equal(parseTokenInput(MINT), MINT)
  assert.equal(parseTokenInput(`  ${MINT}\n`), MINT)
  assert.equal(parseTokenInput(`solana:${MINT}?amount=1`), MINT)
  assert.equal(parseTokenInput(`Look at this one https://pump.fun/coin/${MINT} 🚀`), MINT)
  assert.equal(parseTokenInput(`https://birdeye.so/token/${MINT}?chain=solana`), MINT)
  assert.equal(parseTokenInput(`https://dexscreener.com/solana/${POOL}`), POOL) // a pool: the backend resolves it
  assert.equal(parseTokenInput(`https://jup.ag/swap/${WSOL}-${MINT}`), MINT) // SOL is never the token meant
  assert.equal(parseTokenInput(`https://jup.ag/swap/SOL-${MINT}`), MINT)
})

test('text without a valid address gives nothing', () => {
  for (const text of [
    null,
    undefined,
    '',
    'hello',
    'https://example.com/a/b',
    MINT.slice(0, 30),
    `${MINT}`.replace('8', '0'),
    WSOL,
  ]) {
    assert.equal(parseTokenInput(text), null, String(text))
  }
  // 44 base58 characters that do not decode to 32 bytes
  assert.equal(parseTokenInput('z'.repeat(44)), null)
})

const NOW = Date.parse('2026-12-13T00:00:00Z')
const healthy: ReportFacts = {
  blockedExtensions: [],
  freezeAuthorityActive: false,
  liquiditySol: 1496.2,
  mintAuthorityActive: false,
  poolCreatedAt: NOW / 1000 - 330 * 86_400,
  priceSol: 0.0000175,
  tokenProgram: 'token-2022',
  top10Pct: 40.85,
}
const status = (facts: ReportFacts, id: string, rules = DEFAULT_RULES) =>
  evaluateRules(facts, rules, NOW).rules.find((rule) => rule.id === id)!

test('a healthy token passes every rule, with the figures in the reasons', () => {
  const result = evaluateRules(healthy, DEFAULT_RULES, NOW)
  assert.equal(result.verdict, 'pass')
  assert.equal(result.failed, 0)
  assert.deepEqual(
    result.rules.map((rule) => [rule.id, rule.status]),
    [
      ['mint_authority', 'pass'],
      ['freeze_authority', 'pass'],
      ['extensions', 'pass'],
      ['liquidity', 'pass'],
      ['top10', 'pass'],
      ['pool_age', 'pass'],
      ['price_gap', 'later'],
    ],
  )
  assert.equal(status(healthy, 'liquidity').text, 'About 1,496 SOL in the pool. Your minimum is 50 SOL.')
  assert.equal(status(healthy, 'top10').text, 'The 10 largest wallets hold 40.9%. Your limit is 50%.')
  assert.equal(status(healthy, 'pool_age').text, 'The pool is 330 days old. Your minimum is 3 days.')
})

test('each broken rule fails with its reason and names the program error', () => {
  const bad: ReportFacts = {
    ...healthy,
    blockedExtensions: ['Permanent delegate', 'Transfer hook'],
    freezeAuthorityActive: true,
    liquiditySol: 12.4,
    mintAuthorityActive: true,
    poolCreatedAt: NOW / 1000 - 5 * 3600,
    top10Pct: 83.37,
  }
  const result = evaluateRules(bad, DEFAULT_RULES, NOW)
  assert.equal(result.verdict, 'block')
  assert.equal(result.failed, 6)
  assert.equal(status(bad, 'liquidity').text, 'Only about 12.4 SOL in the pool, below your minimum of 50 SOL.')
  assert.equal(status(bad, 'top10').text, 'The 10 largest wallets hold 83.4%, above your limit of 50%.')
  assert.equal(status(bad, 'pool_age').text, 'The pool is only 5 hours old, younger than your minimum of 3 days.')
  assert.match(status(bad, 'extensions').text, /permanent delegate, transfer hook/)
  assert.deepEqual(
    result.rules.filter((rule) => rule.status === 'fail').map((rule) => rule.error),
    [
      'MintAuthorityActive',
      'FreezeAuthorityActive',
      'TransferHookExtension',
      'LiquidityTooLow',
      'HolderConcentrationTooHigh',
      'PoolTooYoung',
    ],
  )
})

test('unknown figures are never counted as safe', () => {
  const unknown: ReportFacts = {
    ...healthy,
    blockedExtensions: null,
    liquiditySol: null,
    mintAuthorityActive: null,
    poolCreatedAt: null,
    top10Pct: null,
  }
  const result = evaluateRules(unknown, DEFAULT_RULES, NOW)
  // What only CoinGecko knows fails closed on-chain, so it fails here too.
  assert.equal(status(unknown, 'top10').status, 'fail')
  assert.equal(status(unknown, 'pool_age').status, 'fail')
  assert.equal(result.verdict, 'block')
  // What the chain itself decides is shown as unknown until it is read.
  assert.equal(status(unknown, 'mint_authority').status, 'unknown')
  assert.equal(status(unknown, 'liquidity').status, 'unknown')
  assert.equal(evaluateRules({ ...healthy, mintAuthorityActive: null }, DEFAULT_RULES, NOW).verdict, 'unsure')
  // With the limits switched off, unknown CoinGecko data no longer blocks.
  const open = { ...DEFAULT_RULES, maxTop10Pct: 100, minPoolAgeSecs: 0 }
  assert.equal(status(unknown, 'top10', open).status, 'pass')
  assert.equal(status(unknown, 'pool_age', open).status, 'pass')
})

test('numbers are written the way a person reads them', () => {
  assert.equal(formatUsd(172763.4), '$172,763')
  assert.equal(formatUsd(0.0010307172), '$0.001031')
  assert.equal(formatUsd(null), '–')
  assert.equal(formatSmall(0.0000173263), '0.00001733')
  assert.equal(formatSmall(12.345), '12.35')
  assert.equal(formatSol(0.25), '0.25 SOL')
  assert.equal(formatSol(1496.26), '1,496 SOL')
  assert.equal(formatDuration(60), '1 minute')
  assert.equal(formatDuration(3600), '1 hour')
  assert.equal(formatDuration(3 * 86_400), '3 days')
})

test('a rules account is decoded field by field', async () => {
  const { decodeRulesAccount, findRulesAddress, GUARD_PROGRAM } =
    await import('../src/features/guard/data-access/guard-program')
  const { getAddressEncoder, address } = await import('@solana/kit')
  const encode = (text: string) => new Uint8Array(getAddressEncoder().encode(address(text)))

  const data = new Uint8Array(8 + 32 * 3 + 8 + 4 + 2 + 2 + 2 + 1 + 180)
  data.set([12, 186, 182, 174, 196, 165, 88, 15], 0)
  data.set(encode(MINT), 8) // owner
  data.set(encode(POOL), 40) // attestor
  data.set(encode(WSOL), 72) // quote mint
  const view = new DataView(data.buffer)
  view.setBigUint64(104, 50_000_000_000n, true)
  view.setUint32(112, 259_200, true)
  view.setUint16(116, 5000, true)
  view.setUint16(118, 500, true)
  view.setUint16(120, 1500, true)

  const account = decodeRulesAccount(data)!
  assert.deepEqual(account, {
    attestor: POOL,
    maxExitSlippageBps: 1500,
    maxPriceDeviationBps: 500,
    maxTop10Bps: 5000,
    minLiquidity: 50_000_000_000n,
    minPoolAgeSecs: 259_200,
    owner: MINT,
    quoteMint: WSOL,
  })
  assert.equal(decodeRulesAccount(new Uint8Array(200)), null) // not a rules account
  assert.equal(decodeRulesAccount(data.subarray(0, 60)), null)
  assert.deepEqual(rulesFromAccount(account), DEFAULT_RULES) // these are the defaults, as stored on-chain
  assert.deepEqual(rulesToOnChain(DEFAULT_RULES), {
    maxExitSlippageBps: 1500,
    maxPriceDeviationBps: 500,
    maxTop10Bps: 5000,
    minLiquidity: 50_000_000_000n,
    minPoolAgeSecs: 259_200,
  })

  // The address the program itself derives: seeds ["rules", wallet].
  assert.equal(GUARD_PROGRAM, 'A4LaXFyrQQ8pLhQN4WtfqD3A93izk8wxar34fC2x2TCQ')
  assert.match(await findRulesAddress(address(MINT)), /^[1-9A-HJ-NP-Za-km-z]{32,44}$/)
})
