import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, test } from 'node:test';

import { MINT, POOL, TEST_KEY, stubNetwork, testEnv, tokenFixtures } from './helpers.js';

testEnv();
process.env.WATCH_STORE_FILE = join(mkdtempSync(join(tmpdir(), 'guarded-api-')), 'store.json');
const { clearCoinGeckoCache } = await import('../src/coingecko.js');
const health = await import('../api/health.js');
const report = await import('../api/report.js');
const attest = await import('../api/attest.js');
const watch = await import('../api/watch.js');
const alerts = await import('../api/alerts.js');
const scenarios = await import('../api/scenarios.js');
const { HttpError } = await import('../src/config.js');
const { json, route } = await import('../src/http.js');
const { callerOf, countRequest, resetRequestLimits } = await import('../src/limits.js');

beforeEach(() => {
  clearCoinGeckoCache();
  resetRequestLimits();
});
const get = (path: string) => new Request(`http://localhost${path}`);
const post = (path: string, body: unknown) => new Request(`http://localhost${path}`, { method: 'POST', body: JSON.stringify(body) });

test('GET /api/health shows public keys only', async () => {
  const response = await health.GET(get('/api/health'));
  const text = await response.text();
  const body = JSON.parse(text);
  assert.equal(body.coingeckoKeyConfigured, true);
  assert.match(body.attestors.devnet, /^[1-9A-HJ-NP-Za-km-z]{43,44}$/);
  assert.equal(body.attestors.mainnet, null);
  assert.equal(body.watcher, false);
  assert.equal(typeof body.uptimeSec, 'number');
  assert.ok(!text.includes(TEST_KEY) && !text.includes(process.env.ATTESTOR_SECRET_DEVNET!));
});

test('GET /api/report validates its input and answers with the report', async () => {
  stubNetwork(tokenFixtures());
  assert.equal((await report.GET(get('/api/report'))).status, 400);
  assert.equal((await report.GET(get('/api/report?mint=not-an-address'))).status, 400);
  const ok = await report.GET(get(`/api/report?mint=${MINT}`));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('access-control-allow-origin'), '*');
  assert.equal((await ok.json()).symbol, 'PENGUIN');
  const unknown = await report.GET(get('/api/report?mint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'));
  assert.equal(unknown.status, 404);
  assert.deepEqual(Object.keys(await unknown.json()), ['error']);
});

test('GET /api/attest validates its input and never caches', async () => {
  stubNetwork(tokenFixtures());
  assert.equal((await attest.GET(get('/api/attest?mint=nope'))).status, 400);
  assert.equal((await attest.GET(get(`/api/attest?mint=${MINT}&cluster=testnet`))).status, 400);
  assert.equal((await attest.GET(get(`/api/attest?mint=${MINT}&pool=xyz`))).status, 400);
  assert.equal((await attest.GET(get(`/api/attest?mint=${MINT}`))).status, 503); // no mainnet key in this test
  // Devnet snapshots exist for judge-mode scenarios only.
  assert.equal((await attest.GET(get(`/api/attest?mint=${MINT}&cluster=devnet`))).status, 400);
});

test('POST /api/watch registers tokens and GET /api/alerts reads the alarms', async () => {
  const id = 'installation-id-0123456789';
  const bad = [
    { id: 'short', watches: [] },
    { id, watches: 'x' },
    { id, pushToken: 'not-a-token', watches: [] },
    { id, watches: [{ cluster: 'mainnet', mint: 'abc' }] },
    { id, watches: [{ cluster: 'devnet', mint: MINT }] }, // a devnet watch needs the pool vault
    { id, watches: [{ cluster: 'mainnet', mint: MINT, quoteVault: POOL }] },
  ];
  for (const body of bad) assert.equal((await watch.POST(post('/api/watch', body))).status, 400, JSON.stringify(body));
  assert.equal((await watch.POST(new Request('http://localhost/api/watch', { method: 'POST', body: 'not json' }))).status, 400);

  const ok = await watch.POST(
    post('/api/watch', {
      id,
      pushToken: 'ExponentPushToken[abc123]',
      watches: [
        { cluster: 'mainnet', mint: MINT, symbol: 'PENGUIN<script>' },
        { cluster: 'devnet', mint: MINT, quoteVault: POOL },
      ],
    }),
  );
  assert.deepEqual(await ok.json(), { ok: true, watching: 2, rules: { liquidityDropPct: 25, priceDropPct: 40, windowSec: 300 } });

  const { getStore } = await import('../src/store.js');
  const [saved] = await getStore().list();
  assert.equal(saved.watches[0].symbol, 'PENGUINscript');
  await getStore().addAlert(id, { at: 10, cluster: 'mainnet', mint: MINT, kind: 'liquidity_drop', dropPct: 60, windowSec: 30, from: 10, to: 4, title: 't', body: 'b' });

  assert.equal((await alerts.GET(get('/api/alerts'))).status, 400);
  const known = await (await alerts.GET(get(`/api/alerts?id=${id}`))).json();
  assert.equal(known.alerts.length, 1);
  assert.equal(known.registered, true);
  assert.equal((await (await alerts.GET(get(`/api/alerts?id=${id}&since=10`))).json()).alerts.length, 0);

  assert.equal((await watch.DELETE(new Request(`http://localhost/api/watch?id=${id}`, { method: 'DELETE' }))).status, 200);
  assert.equal((await getStore().list()).length, 0);
  // An installation the backend does not know (it restarted, say) is told so.
  assert.deepEqual(await (await alerts.GET(get(`/api/alerts?id=${id}`))).json(), { alerts: [], registered: false });
});

test('a CORS pre-flight is answered without running the handler', async () => {
  const response = await watch.POST(new Request('http://localhost/api/watch', { method: 'OPTIONS' }));
  assert.equal(response.status, 204);
  assert.match(response.headers.get('access-control-allow-methods') ?? '', /POST/);
});

test('the caller is taken from the header the host writes, before one a client can forge', () => {
  const from = (headers: Record<string, string>) => callerOf(new Request('http://localhost/', { headers }));
  assert.equal(from({}), null);
  assert.equal(from({ 'x-forwarded-for': '203.0.113.5, 10.0.0.1' }), '203.0.113.5');
  assert.equal(from({ 'x-forwarded-for': '6.6.6.6, 203.0.113.5', 'cf-connecting-ip': '203.0.113.5' }), '203.0.113.5');
  assert.equal(from({ 'x-real-ip': '203.0.113.8', 'x-forwarded-for': '6.6.6.6' }), '203.0.113.8');
});

test('a caller over an endpoint limit gets 429, per caller and per window', async () => {
  const limit = { bucket: 'test', max: 2, windowMs: 1_000 };
  countRequest(limit, '203.0.113.1', 0);
  countRequest(limit, '203.0.113.1', 10);
  assert.throws(() => countRequest(limit, '203.0.113.1', 20), (e: unknown) => e instanceof HttpError && e.status === 429);
  countRequest(limit, '203.0.113.2', 20); // another caller
  countRequest(limit, '203.0.113.1', 1_005); // the window moved on
  countRequest(limit, null, 20); // no proxy in front: a developer's machine, never limited

  // Through a handler: the answer is JSON like any other error.
  const handler = route(() => json({ ok: true }), { bucket: 'test-route', max: 1, windowMs: 60_000 });
  const call = () => handler(new Request('http://localhost/x', { headers: { 'x-forwarded-for': '203.0.113.3' } }));
  assert.equal((await call()).status, 200);
  const over = await call();
  assert.equal(over.status, 429);
  assert.match((await over.json()).error, /too many requests/);
  // A real endpoint carries a limit: /api/scenarios allows 120 a minute.
  const scenario = () => scenarios.GET(new Request('http://localhost/api/scenarios', { headers: { 'x-forwarded-for': '203.0.113.4' } }));
  for (let i = 0; i < 120; i++) assert.equal((await scenario()).status, 200);
  assert.equal((await scenario()).status, 429);
});
