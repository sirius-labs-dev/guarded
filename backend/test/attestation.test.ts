import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

import { ATTESTATION_LEN, encodeAttestation, priceFraction, rawHash } from '../src/attestation.js';
import { decodeBase58, encodeBase58, isAddress } from '../src/base58.js';

import { MINT } from './helpers.js';

test('the attestation is 80 bytes in the layout the guard program reads', () => {
  const raw = '{"data":1}';
  const a = encodeAttestation({
    mint: decodeBase58(MINT),
    expirySlot: 0x0102030405,
    priceNum: 123_456_789n,
    priceDen: 987_654_321n,
    top10Bps: 4096,
    poolCreatedAt: 1_768_591_752,
    sellSharePct: 56,
    gtScore: 67,
    rawJson: raw,
  });
  assert.equal(a.length, ATTESTATION_LEN);
  assert.equal(a.length, 80);
  assert.equal(encodeBase58(a.subarray(0, 32)), MINT);
  assert.equal(a.readBigUInt64LE(32), 0x0102030405n);
  assert.equal(a.readBigUInt64LE(40), 123_456_789n);
  assert.equal(a.readBigUInt64LE(48), 987_654_321n);
  assert.equal(a.readUInt16LE(56), 4096);
  assert.equal(a.readUInt32LE(58), 1_768_591_752);
  assert.equal(a[62], 56);
  assert.equal(a[63], 67);
  assert.deepEqual(a.subarray(64, 80), createHash('sha256').update(raw).digest().subarray(0, 16));
  assert.deepEqual(rawHash(raw), a.subarray(64, 80));
});

test('the price fraction keeps the price to better than one part in a million', () => {
  for (const [price, decimals] of [
    [0.0000175293900565759, 6],
    [3.2e-10, 9],
    [0.5, 6],
    [1234.5, 2],
    [7.1e-8, 0],
  ] as const) {
    const { num, den } = priceFraction(price, decimals);
    assert.ok(num > 0n && den > 0n && num < 1n << 64n && den < 1n << 64n);
    // num lamports buy den smallest token units
    const back = Number(num) / 1e9 / (Number(den) / 10 ** decimals);
    assert.ok(Math.abs(back / price - 1) < 1e-6, `${price} came back as ${back}`);
  }
});

test('base58 round-trips and recognises addresses', () => {
  assert.equal(encodeBase58(decodeBase58(MINT)), MINT);
  assert.equal(decodeBase58('11111111111111111111111111111111').length, 32);
  assert.ok(isAddress(MINT));
  for (const bad of [null, '', 'abc', MINT + '1', MINT.replace('8', '0'), 'O'.repeat(44)]) assert.equal(isAddress(bad), false);
});
