import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { MINT, POOL, stubNetwork, testEnv, tokenFixtures } from './helpers.js';

testEnv();
const { clearCoinGeckoCache } = await import('../src/coingecko.js');
const { buildReport } = await import('../src/report.js');
const { loadToken } = await import('../src/token.js');

const NOW = Date.parse('2026-12-13T00:00:00Z');
beforeEach(() => clearCoinGeckoCache());
const check = (report: any, id: string) => report.checks.find((c: any) => c.id === id);

test('a report is built from CoinGecko token info and the largest SOL pool', async () => {
  stubNetwork(tokenFixtures());
  const report = buildReport(await loadToken(MINT), NOW);

  assert.equal(report.symbol, 'PENGUIN');
  assert.equal(report.decimals, 6);
  assert.equal(report.pool?.address, POOL); // the SOL pool with the largest reserve, not the USDC pool
  assert.equal(report.attribution, 'Data by CoinGecko API');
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
    assert.match(c.source, /^GET \/onchain\//);
    assert.ok(['live', 'attested', 'info'].includes(c.enforced));
    assert.ok(c.text.length > 10);
  }
  assert.deepEqual(
    report.checks.filter((c: any) => c.enforced !== 'info').map((c: any) => [c.id, c.enforced]),
    [
      ['mint_authority', 'live'],
      ['freeze_authority', 'live'],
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
  const report = buildReport(await loadToken(MINT), NOW);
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
  const report = buildReport(await loadToken(MINT), NOW);
  for (const id of ['mint_authority', 'top10_holders', 'gt_score']) assert.equal(check(report, id).status, 'unknown', id);
  assert.notEqual(report.verdict, 'ok');
});

test('a token with no SOL pool, or still on its bonding curve, cannot be guarded', async () => {
  const fixtures = tokenFixtures({ info: (t) => (t.launchpad_details.completed = false) });
  stubNetwork({ ...fixtures, [`/tokens/${MINT}/pools`]: '{"data":[]}' });
  const noPool = buildReport(await loadToken(MINT), NOW);
  assert.equal(noPool.guardable, false);
  assert.equal(noPool.pool, null);
  assert.equal(check(noPool, 'liquidity').status, 'unknown');
  assert.equal(check(noPool, 'bonding_curve').status, 'warn');

  clearCoinGeckoCache();
  stubNetwork(fixtures);
  assert.equal(buildReport(await loadToken(MINT), NOW).guardable, false);
});
