import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseG1 } from '../src/cg-stream.js';

const g1 = { c: 'G1', n: 'solana', ta: 'Mint111', pa: 'Pool111', p: 1.25, r: 50_000, t: 1_797_200_000 };

test('a complete G1 message becomes a price in milliseconds', () => {
  assert.deepEqual(parseG1(g1), { mint: 'Mint111', priceUsd: 1.25, reserveUsd: 50_000, pool: 'Pool111', at: 1_797_200_000_000 });
});

test('a null price, reserve or time is dropped, not read as zero', () => {
  for (const field of ['p', 'r', 't']) {
    assert.equal(parseG1({ ...g1, [field]: null }), null, `${field}: null`);
    assert.equal(parseG1({ ...g1, [field]: undefined }), null, `${field}: missing`);
    assert.equal(parseG1({ ...g1, [field]: 'n/a' }), null, `${field}: text`);
  }
  assert.equal(parseG1({ ...g1, ta: null }), null);
});

test('a real zero reserve still counts', () => {
  assert.equal(parseG1({ ...g1, r: 0 })?.reserveUsd, 0);
});
