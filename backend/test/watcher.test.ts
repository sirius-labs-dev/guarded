import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import type { PushMessage } from '../src/push.js';
import { FileStore, MemoryStore } from '../src/store.js';
import { Watcher, type WatcherOptions } from '../src/watcher.js';

import { MINT } from './helpers.js';

const VAULT = 'DRAf8QxQY86h7yeHdo9GytXAF6GoTTT8oZjknwXV6dCS';
const OTHER = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const TOKEN = 'ExponentPushToken[abcDEF123_-]';

function setup(balances: { value: (bigint | null)[] } = { value: [] }) {
  const pushes: PushMessage[] = [];
  const options: WatcherOptions = {
    windowMs: 300_000,
    liquidityDropPct: 25,
    priceDropPct: 40,
    cooldownMs: 600_000,
    syncMs: 10_000,
    devnetPollMs: 5_000,
    readBalances: async () => balances.value,
    push: async (messages) => void pushes.push(...messages),
    log: () => undefined,
  };
  const store = new MemoryStore();
  return { store, pushes, watcher: new Watcher(store, options), balances };
}

test('a mainnet liquidity fall alerts exactly the installations watching that token', async () => {
  const { store, pushes, watcher } = setup();
  await store.put({ id: 'holder-with-push-0001', pushToken: TOKEN, watches: [{ cluster: 'mainnet', mint: MINT, symbol: 'PENGUIN' }], updatedAt: 0 });
  await store.put({ id: 'holder-no-push-00002', watches: [{ cluster: 'mainnet', mint: MINT }], updatedAt: 0 });
  await store.put({ id: 'someone-else-0000003', pushToken: TOKEN, watches: [{ cluster: 'mainnet', mint: OTHER }], updatedAt: 0 });
  await watcher.sync();

  const t0 = 1_800_000_000_000;
  await watcher.onPrice({ mint: MINT, priceUsd: 0.002, reserveUsd: 170_000, pool: VAULT, at: t0 });
  await watcher.onPrice({ mint: MINT, priceUsd: 0.0019, reserveUsd: 168_000, pool: VAULT, at: t0 + 20_000 });
  assert.equal(watcher.alertsRaised, 0);
  await watcher.onPrice({ mint: MINT, priceUsd: 0.0015, reserveUsd: 40_000, pool: VAULT, at: t0 + 45_000 });

  const [alert] = await store.alerts('holder-with-push-0001', 0);
  assert.equal(alert.kind, 'liquidity_drop');
  assert.equal(alert.mint, MINT);
  assert.equal(alert.title, 'PENGUIN: liquidity −76% in 45 s');
  assert.match(alert.body, /\$170,000 → \$40,000/);
  assert.equal((await store.alerts('holder-no-push-00002', 0)).length, 1);
  assert.equal((await store.alerts('someone-else-0000003', 0)).length, 0);

  assert.equal(pushes.length, 1); // only the installation with a push token
  assert.equal(pushes[0].to, TOKEN);
  assert.deepEqual(pushes[0].data, { cluster: 'mainnet', mint: MINT, kind: 'liquidity_drop' });

  // alerts can be fetched incrementally
  assert.equal((await store.alerts('holder-with-push-0001', alert.at)).length, 0);
});

test('a price collapse with the reserve intact raises a price alert', async () => {
  const { store, watcher } = setup();
  await store.put({ id: 'holder-with-push-0001', watches: [{ cluster: 'mainnet', mint: MINT, symbol: 'PENGUIN' }], updatedAt: 0 });
  await watcher.sync();
  await watcher.onPrice({ mint: MINT, priceUsd: 1, reserveUsd: 100_000, pool: VAULT, at: 1_000 });
  await watcher.onPrice({ mint: MINT, priceUsd: 0.5, reserveUsd: 90_000, pool: VAULT, at: 61_000 });
  const alerts = await store.alerts('holder-with-push-0001', 0);
  assert.deepEqual(alerts.map((a) => a.kind), ['price_drop']);
});

test('a devnet demo pool is watched through its quote vault', async () => {
  const balances = { value: [5_000_000_000n] as (bigint | null)[] };
  const { store, pushes, watcher } = setup(balances);
  await store.put({ id: 'judge-installation-01', pushToken: TOKEN, watches: [{ cluster: 'devnet', mint: MINT, symbol: 'DEMO', quoteVault: VAULT }], updatedAt: 0 });
  await watcher.sync();

  await watcher.pollDevnet(0);
  balances.value = [null]; // an RPC hiccup is not a rug
  await watcher.pollDevnet(5_000);
  assert.equal(watcher.alertsRaised, 0);
  balances.value = [400_000_000n]; // the creator pulled the liquidity
  await watcher.pollDevnet(10_000);

  const [alert] = await store.alerts('judge-installation-01', 0);
  assert.equal(alert.cluster, 'devnet');
  assert.equal(alert.title, 'DEMO: liquidity −92% in 10 s');
  assert.match(alert.body, /^Devnet demo pool\./);
  assert.equal(pushes.length, 1);
});

test('an alert still reaches the phone when it cannot be stored', async () => {
  const { store, pushes, watcher } = setup();
  await store.put({ id: 'holder-with-push-0001', pushToken: TOKEN, watches: [{ cluster: 'mainnet', mint: MINT }], updatedAt: 0 });
  await watcher.sync();
  store.addAlert = async () => {
    throw new Error('disk full');
  };
  await watcher.onPrice({ mint: MINT, priceUsd: 1, reserveUsd: 100_000, pool: VAULT, at: 0 });
  await watcher.onPrice({ mint: MINT, priceUsd: 1, reserveUsd: 10_000, pool: VAULT, at: 1_000 }); // must not throw
  assert.equal(pushes.length, 1);
});

test('two processes can write the file store at the same time', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'guarded-store-')), 'store.json');
  const a = new FileStore(path);
  const b = new FileStore(path);
  const alert = { at: 1, cluster: 'mainnet' as const, mint: MINT, kind: 'price_drop' as const, dropPct: 50, windowSec: 1, from: 2, to: 1, title: 't', body: 'b' };
  await a.put({ id: 'installation-000001', watches: [], updatedAt: 1 });
  await Promise.all(Array.from({ length: 40 }, (_, i) => (i % 2 ? a : b).addAlert('installation-000001', { ...alert, at: i + 1 })));
  assert.equal((await a.alerts('installation-000001', 0)).length, 40);
  assert.deepEqual(readdirSync(dirname(path)), ['store.json']); // no temporary files left behind
});

test('the file store is shared between the API process and the watcher process', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'guarded-store-')), 'store.json');
  const api = new FileStore(path);
  const watcher = new FileStore(path);
  await api.put({ id: 'installation-000001', watches: [{ cluster: 'mainnet', mint: MINT }], updatedAt: 1 });
  assert.equal((await watcher.list()).length, 1);
  await watcher.addAlert('installation-000001', { at: 5, cluster: 'mainnet', mint: MINT, kind: 'liquidity_drop', dropPct: 50, windowSec: 10, from: 2, to: 1, title: 't', body: 'b' });
  assert.equal((await api.alerts('installation-000001', 0)).length, 1);
  await api.remove('installation-000001');
  assert.equal((await watcher.list()).length, 0);
  assert.equal((await watcher.alerts('installation-000001', 0)).length, 0);
});
