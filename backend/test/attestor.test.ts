import assert from 'node:assert/strict';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { beforeEach, test } from 'node:test';

import { MINT, POOL, SLOT, TEST_KEY, stubNetwork, testEnv, tokenFixtures } from './helpers.js';

testEnv();
const { attest } = await import('../src/attestor.js');
const { decodeBase58, encodeBase58 } = await import('../src/base58.js');
const { clearCoinGeckoCache } = await import('../src/coingecko.js');
const { HttpError } = await import('../src/config.js');

beforeEach(() => clearCoinGeckoCache());

const publicKey = (address: string) =>
  createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), decodeBase58(address)]), format: 'der', type: 'spki' });

test('the attestor signs the CoinGecko figures for a token', async () => {
  const calls = stubNetwork(tokenFixtures());
  const a = await attest({ mint: MINT, cluster: 'devnet' });
  const message = Buffer.from(a.message, 'base64');
  const signature = Buffer.from(a.signature, 'base64');

  assert.equal(message.length, 80);
  assert.equal(signature.length, 64);
  assert.ok(verify(null, message, publicKey(a.attestor), signature), 'the signature must verify against the returned key');

  assert.equal(encodeBase58(message.subarray(0, 32)), MINT);
  assert.equal(a.pool, POOL);
  assert.equal(Number(message.readBigUInt64LE(32)), SLOT + 150); // expires 150 slots after the current one
  assert.equal(a.fields.expirySlot, SLOT + 150);
  assert.equal(message.readUInt16LE(56), 4096); // 40.959% of supply in the top 10 wallets
  assert.equal(message.readUInt32LE(58), Date.parse('2026-01-16T19:29:12Z') / 1000);
  assert.equal(message[62], 56);
  assert.equal(message[63], 67);

  // The price is the pool's SOL price, as lamports per smallest token unit.
  const price = Number(message.readBigUInt64LE(40)) / 1e9 / (Number(message.readBigUInt64LE(48)) / 1e6);
  assert.ok(Math.abs(price / 0.0000175293900565759 - 1) < 1e-6);

  // The hash covers exactly the raw CoinGecko bodies that are returned next to it.
  assert.equal(a.raw.length, 2);
  const hash = createHash('sha256').update(a.raw.map((r) => r.body).join('\n')).digest().subarray(0, 16);
  assert.deepEqual(message.subarray(64, 80), hash);
  assert.equal(a.fields.rawHash, hash.toString('hex'));
  assert.equal(a.attribution, 'Powered by CoinGecko API');

  // The CoinGecko key goes out in a header only, and never comes back.
  const coingecko = calls.filter((c) => c.url.includes('coingecko'));
  assert.ok(coingecko.length >= 3);
  for (const c of coingecko) {
    assert.equal(c.headers['x-cg-pro-api-key'], TEST_KEY);
    assert.ok(!c.url.includes(TEST_KEY));
  }
  assert.ok(!JSON.stringify(a).includes(TEST_KEY));
});

test('unknown holder data and pool age are encoded so that a rule on them fails', async () => {
  stubNetwork(
    tokenFixtures({
      info: (t) => (t.holders = null),
      pool: (p) => (p.attributes.pool_created_at = null),
    }),
  );
  const message = Buffer.from((await attest({ mint: MINT, cluster: 'devnet' })).message, 'base64');
  assert.equal(message.readUInt16LE(56), 10_000);
  assert.equal(message.readUInt32LE(58), 0);
});

test('a token priced on the quote side of its pool uses the quote-side price', async () => {
  stubNetwork(
    tokenFixtures({
      pool: (p) => {
        [p.relationships.base_token, p.relationships.quote_token] = [p.relationships.quote_token, p.relationships.base_token];
        p.attributes.quote_token_price_native_currency = '0.002';
        p.attributes.base_token_price_native_currency = '1.0';
      },
    }),
  );
  const a = await attest({ mint: MINT, pool: POOL, cluster: 'devnet' });
  assert.equal(a.fields.priceSol, 0.002);
});

test('the attestor refuses instead of guessing', async () => {
  const refuses = async (status: number, run: () => Promise<unknown>) =>
    assert.rejects(run, (e: unknown) => e instanceof HttpError && e.status === status);

  // a pool that does not pair the token with SOL
  stubNetwork(tokenFixtures({ pool: (p) => (p.relationships.quote_token.data.id = 'solana_EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v') }));
  await refuses(400, () => attest({ mint: MINT, pool: POOL, cluster: 'devnet' }));

  // no price
  clearCoinGeckoCache();
  stubNetwork(tokenFixtures({ pool: (p) => (p.attributes.base_token_price_native_currency = null) }));
  await refuses(502, () => attest({ mint: MINT, cluster: 'devnet' }));

  // a token CoinGecko does not know
  clearCoinGeckoCache();
  stubNetwork({});
  await refuses(404, () => attest({ mint: MINT, cluster: 'devnet' }));

  // CoinGecko down
  clearCoinGeckoCache();
  stubNetwork({ [`/tokens/${MINT}/info`]: 500, [`/tokens/${MINT}/pools`]: 500 });
  await refuses(502, () => attest({ mint: MINT, cluster: 'devnet' }));

  // no signing key for the cluster
  clearCoinGeckoCache();
  stubNetwork(tokenFixtures());
  await refuses(503, () => attest({ mint: MINT, cluster: 'mainnet' }));
});
