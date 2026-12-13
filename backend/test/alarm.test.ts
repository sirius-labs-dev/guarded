import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DropDetector } from '../src/alarm.js';

const MIN = 60_000;
const detector = () => new DropDetector({ windowMs: 5 * MIN, dropPct: 25, cooldownMs: 10 * MIN });

test('a sharp fall inside the window is reported once', () => {
  const d = detector();
  assert.equal(d.push('pool', 100_000, 0), null);
  assert.equal(d.push('pool', 98_000, 1 * MIN), null);
  const drop = d.push('pool', 30_000, 2 * MIN);
  assert.ok(drop);
  assert.equal(drop.from, 100_000);
  assert.equal(drop.to, 30_000);
  assert.equal(Math.round(drop.dropPct), 70);
  assert.equal(drop.windowSec, 120);
  // staying low, or falling a little more, is the same event
  assert.equal(d.push('pool', 29_000, 3 * MIN), null);
  assert.equal(d.push('pool', 25_000, 4 * MIN), null);
});

test('ordinary movement and slow declines are not reported', () => {
  const d = detector();
  let value = 100_000;
  for (let minute = 0; minute <= 60; minute++) {
    assert.equal(d.push('pool', value, minute * MIN), null, `minute ${minute}`);
    value *= 0.97; // 3% a minute: about 14% in any five minutes
  }
  const wobble = detector();
  for (let i = 0; i < 50; i++) assert.equal(wobble.push('pool', 100_000 * (1 + 0.1 * Math.sin(i)), i * 10_000), null);
});

test('a second fall is reported after the cooldown, and keys are independent', () => {
  const d = detector();
  d.push('a', 100, 0);
  d.push('b', 100, 0);
  assert.ok(d.push('a', 50, MIN));
  assert.equal(d.push('b', 90, MIN), null);
  assert.equal(d.push('a', 20, 2 * MIN), null); // inside the cooldown
  d.push('a', 20, 11 * MIN);
  assert.ok(d.push('a', 5, 12 * MIN)); // after it
  assert.ok(d.push('b', 60, 2 * MIN));
});

test('bad readings are ignored', () => {
  const d = detector();
  d.push('pool', 100, 0);
  assert.equal(d.push('pool', Number.NaN, 1), null);
  assert.equal(d.push('pool', -5, 2), null);
  assert.equal(d.push('pool', 99, 3), null);
  assert.equal(detector().push('empty', 0, 0), null);
});
