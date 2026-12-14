import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { MINT, POOL, TOKEN_2022_PROGRAM, TOKEN_PROGRAM, mintData, stubNetwork, testEnv, tokenFixtures } from './helpers.js';

testEnv();
const { clearCoinGeckoCache } = await import('../src/coingecko.js');
const { buildReport } = await import('../src/report.js');
const { loadChart, loadToken, loadTokenOrPool } = await import('../src/token.js');
const { parseMint } = await import('../src/mint.js');
const { HttpError } = await import('../src/config.js');

const NOW = Date.parse('2026-12-13T00:00:00Z');
const now = NOW;
beforeEach(() => clearCoinGeckoCache());
const check = (report: any, id: string) => report.checks.find((c: any) => c.id === id);

test('a report is built from CoinGecko token info and the largest SOL pool', async () => {
  stubNetwork(tokenFixtures());
  const report = buildReport(await loadToken(MINT), { now });

  assert.equal(report.symbol, 'PENGUIN');
  assert.equal(report.decimals, 6);
  assert.equal(report.pool?.address, POOL); // the SOL pool with the largest reserve, not the USDC pool
  assert.equal(report.attribution, 'Powered by CoinGecko API');
  assert.equal(report.guardable, true);
  assert.equal(report.price.sol, 0.0000175293900565759);

  assert.equal(check(report, 'mint_authority').status, 'ok');
  assert.equal(check(report, 'freeze_authority').status, 'ok');
  assert.equal(check(report, 'top10_holders').status, 'warn'); // 40.959%
  assert.equal(check(report, 'top10_holders').value, 40.959);
  assert.equal(check(report, 'pool_age').status, 'ok');
  assert.equal(check(report, 'liquidity').status, 'ok');
  assert.equal(check(report, 'sell_pressure').value, 56); // 102 sells of 182 trades
  assert.equal(check(report, 'gt_score').value, 67);
  assert.equal(report.verdict, 'caution');

  // Every check says where its figure came from and how it is enforced.
  for (const c of report.checks) {
    assert.match(c.source, /^(GET \/onchain\/|Solana RPC )/);
    assert.ok(['live', 'attested', 'info'].includes(c.enforced));
    assert.ok(c.text.length > 10);
  }
  assert.deepEqual(
    report.checks.filter((c: any) => c.enforced !== 'info').map((c: any) => [c.id, c.enforced]),
    [
      ['mint_authority', 'live'],
      ['freeze_authority', 'live'],
      ['token_extensions', 'live'],
      ['top10_holders', 'attested'],
      ['pool_age', 'attested'],
      ['liquidity', 'live'],
    ],
  );
});

test('a live mint authority, a new pool and thin liquidity are flagged as danger', async () => {
  stubNetwork(
    tokenFixtures({
      info: (t) => {
        t.mint_authority = 'yes';
        t.holders.distribution_percentage.top_10 = '71.2';
      },
      pool: (p) => {
        p.attributes.pool_created_at = new Date(NOW - 3_600_000).toISOString();
        p.attributes.reserve_in_usd = '4200.5';
        p.attributes.transactions.h1 = { buys: 5, sells: 95, buyers: 4, sellers: 60 };
      },
    }),
  );
  const report = buildReport(await loadToken(MINT), { now });
  assert.equal(report.verdict, 'danger');
  for (const id of ['mint_authority', 'top10_holders', 'pool_age', 'liquidity', 'sell_pressure']) assert.equal(check(report, id).status, 'danger', id);
  assert.match(check(report, 'pool_age').text, /is 1 hour old/);
});

test('missing data is reported as unknown, never as safe', async () => {
  stubNetwork(
    tokenFixtures({
      info: (t) => {
        t.mint_authority = null;
        t.holders = null;
        t.gt_score = null;
      },
    }),
  );
  const report = buildReport(await loadToken(MINT), { now });
  for (const id of ['mint_authority', 'top10_holders', 'gt_score']) assert.equal(check(report, id).status, 'unknown', id);
  assert.notEqual(report.verdict, 'ok');
});

test('a token with no SOL pool, or still on its bonding curve, cannot be guarded', async () => {
  const fixtures = tokenFixtures({ info: (t) => (t.launchpad_details.completed = false) });
  stubNetwork({ ...fixtures, [`/tokens/${MINT}/pools`]: '{"data":[]}' });
  const noPool = buildReport(await loadToken(MINT), { now });
  assert.equal(noPool.guardable, false);
  assert.equal(noPool.pool, null);
  assert.equal(check(noPool, 'liquidity').status, 'unknown');
  assert.equal(check(noPool, 'bonding_curve').status, 'warn');

  clearCoinGeckoCache();
  stubNetwork(fixtures);
  assert.equal(buildReport(await loadToken(MINT), { now }).guardable, false);
});

test('what the chain says about the mint wins over CoinGecko, and extensions are checked', async () => {
  stubNetwork(tokenFixtures());
  const data = await loadToken(MINT);

  // CoinGecko says "no" in the fixture; the mint account says the authority is live.
  const live = buildReport(data, { now, mint: parseMint(TOKEN_PROGRAM, mintData({ mintAuthority: true })) });
  assert.equal(check(live, 'mint_authority').status, 'danger');
  assert.equal(check(live, 'mint_authority').onChain, true);
  assert.equal(check(live, 'token_extensions').status, 'ok');
  assert.equal(live.facts.mintAuthorityActive, true);
  assert.equal(live.facts.tokenProgram, 'spl-token');
  assert.equal(live.verdict, 'danger');

  const hooked = buildReport(data, { now, mint: parseMint(TOKEN_2022_PROGRAM, mintData({ extensions: [[18, Buffer.alloc(64)], [14, Buffer.alloc(64, 7)]] })) });
  assert.equal(check(hooked, 'token_extensions').status, 'danger');
  assert.match(check(hooked, 'token_extensions').text, /transfer hook \(a program can block or tax every transfer\)/);
  assert.deepEqual(hooked.facts.blockedExtensions, ['Transfer hook']);

  const harmless = buildReport(data, { now, mint: parseMint(TOKEN_2022_PROGRAM, mintData({ extensions: [[18, Buffer.alloc(64)], [19, Buffer.alloc(100, 1)]] })) });
  assert.equal(check(harmless, 'token_extensions').status, 'ok');
  assert.deepEqual(harmless.facts.blockedExtensions, []);

  // Without the chain read the report says so instead of assuming.
  const unread = buildReport(data, { now, mint: null });
  assert.equal(check(unread, 'token_extensions').status, 'unknown');
  assert.equal(unread.facts.blockedExtensions, null);
  assert.equal(check(unread, 'mint_authority').onChain, false);
});

test('the report carries the figures the rules are compared with, and a 24-hour chart', async () => {
  const ohlcv = { data: { attributes: { ohlcv_list: [[7200, 1, 1, 1, 0.0012, 5], [3600, 1, 1, 1, 0.0011, 5], [0, 1, 1, 1, 0.001, 5], [10800, 1, 1, 1, null, 5]] } } };
  stubNetwork({ ...tokenFixtures(), [`/pools/${POOL}/ohlcv`]: JSON.stringify(ohlcv) });
  const data = await loadToken(MINT);
  const report = buildReport(data, { now, chart: await loadChart(data) });

  assert.deepEqual(report.chart.points, [[0, 0.001], [3600, 0.0011], [7200, 0.0012]]); // oldest first, bad candles dropped
  assert.equal(report.chart.changePct, 20);
  assert.equal(report.facts.top10Pct, 40.959);
  assert.equal(report.facts.poolCreatedAt, Date.parse('2026-01-16T19:29:12Z') / 1000);
  assert.equal(report.facts.priceSol, 0.0000175293900565759);
  // half of the pool's reserve, in SOL at the pool's own SOL price
  const solUsd = Number(JSON.parse(tokenFixtures()[`/pools/${POOL}`]).data.attributes.quote_token_price_usd);
  assert.ok(Math.abs(report.facts.liquiditySol! - 172833.3365 / 2 / solUsd) < 1e-6);
  assert.equal(report.pool!.reserveSol, report.facts.liquiditySol);

  // A chart that cannot be loaded leaves the report intact.
  clearCoinGeckoCache();
  stubNetwork({ ...tokenFixtures(), [`/pools/${POOL}/ohlcv`]: 500 });
  assert.deepEqual(await loadChart(await loadToken(MINT)), []);
});

test('a pool address shared from a DEX site resolves to the token it trades', async () => {
  const fixtures = tokenFixtures();
  stubNetwork(fixtures);
  const data = await loadTokenOrPool(POOL);
  assert.equal(data.mint, MINT);
  assert.equal(data.poolAddress, POOL);
  assert.equal(data.resolvedFromPool, true);
  assert.equal(buildReport(data, { now }).resolvedFromPool, true);
  assert.equal((await loadTokenOrPool(MINT)).resolvedFromPool, false);
  // an address CoinGecko knows neither as a token nor as a pool
  await assert.rejects(() => loadTokenOrPool(TOKEN_PROGRAM), (e: unknown) => e instanceof HttpError && e.status === 404);
});
