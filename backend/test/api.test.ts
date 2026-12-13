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

beforeEach(() => clearCoinGeckoCache());
const get = (path: string) => new Request(`http://localhost${path}`);
const post = (path: string, body: unknown) => new Request(`http://localhost${path}`, { method: 'POST', body: JSON.stringify(body) });

test('GET /api/health shows public keys only', async () => {
  const response = await health.GET(get('/api/health'));
  const text = await response.text();
  const body = JSON.parse(text);
  assert.equal(body.coingeckoKeyConfigured, true);
  assert.match(body.attestors.devnet, /^[1-9A-HJ-NP-Za-km-z]{43,44}$/);
  assert.equal(body.attestors.mainnet, null);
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
  assert.equal((await attest.GET(get('/api/attest?mint=nope&cluster=devnet'))).status, 400);
  assert.equal((await attest.GET(get(`/api/attest?mint=${MINT}&cluster=testnet`))).status, 400);
  assert.equal((await attest.GET(get(`/api/attest?mint=${MINT}&cluster=devnet&pool=xyz`))).status, 400);
  assert.equal((await attest.GET(get(`/api/attest?mint=${MINT}`))).status, 503); // no mainnet key in this test
  const ok = await attest.GET(get(`/api/attest?mint=${MINT}&cluster=devnet&pool=${POOL}`));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  const body = await ok.json();
  assert.equal(body.mint, MINT);
  assert.equal(Buffer.from(body.message, 'base64').length, 80);
  // The snapshot can only name the token whose data it carries.
  const other = await attest.GET(get(`/api/attest?mint=${MINT}&cluster=devnet&attestedMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`));
  assert.equal((await other.json()).mint, MINT);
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
  assert.deepEqual(await ok.json(), { ok: true, watching: 2 });

  const { getStore } = await import('../src/store.js');
  const [saved] = await getStore().list();
  assert.equal(saved.watches[0].symbol, 'PENGUINscript');
  await getStore().addAlert(id, { at: 10, cluster: 'mainnet', mint: MINT, kind: 'liquidity_drop', dropPct: 60, windowSec: 30, from: 10, to: 4, title: 't', body: 'b' });

  assert.equal((await alerts.GET(get('/api/alerts'))).status, 400);
  assert.equal((await (await alerts.GET(get(`/api/alerts?id=${id}`))).json()).alerts.length, 1);
  assert.equal((await (await alerts.GET(get(`/api/alerts?id=${id}&since=10`))).json()).alerts.length, 0);

  assert.equal((await watch.DELETE(new Request(`http://localhost/api/watch?id=${id}`, { method: 'DELETE' }))).status, 200);
  assert.equal((await getStore().list()).length, 0);
});

test('a CORS pre-flight is answered without running the handler', async () => {
  const response = await watch.POST(new Request('http://localhost/api/watch', { method: 'OPTIONS' }));
  assert.equal(response.status, 204);
  assert.match(response.headers.get('access-control-allow-methods') ?? '', /POST/);
});
