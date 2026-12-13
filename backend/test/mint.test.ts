import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { parseMint } from '../src/mint.js';

import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM, mintData } from './helpers.js';

const blocked = (extensions: [number, Buffer][]) => parseMint(TOKEN_2022_PROGRAM, mintData({ extensions }))!.extensions.map((e) => e.blocked?.error ?? null);

test('a plain SPL mint is read: decimals and both authorities', () => {
  assert.deepEqual(parseMint(TOKEN_PROGRAM, mintData({ decimals: 9 })), {
    program: 'spl-token',
    decimals: 9,
    mintAuthorityActive: false,
    freezeAuthorityActive: false,
    extensions: [],
  });
  const live = parseMint(TOKEN_PROGRAM, mintData({ mintAuthority: true, freezeAuthority: true }))!;
  assert.equal(live.mintAuthorityActive, true);
  assert.equal(live.freezeAuthorityActive, true);
});

test('Token-2022 extensions are judged the way the guard program judges them', () => {
  const key = Buffer.alloc(32, 9);
  const feeConfig = (edit: (b: Buffer) => void) => {
    const b = Buffer.alloc(108);
    edit(b);
    return b;
  };
  assert.deepEqual(blocked([[18, Buffer.alloc(64, 1)], [19, Buffer.alloc(120, 1)]]), [null, null]); // metadata
  assert.deepEqual(blocked([[12, key]]), ['PermanentDelegateExtension']);
  assert.deepEqual(blocked([[12, Buffer.alloc(32)]]), [null]); // declared, but nobody holds it
  assert.deepEqual(blocked([[14, Buffer.concat([Buffer.alloc(32), key])]]), ['TransferHookExtension']);
  assert.deepEqual(blocked([[14, Buffer.alloc(64)]]), [null]);
  assert.deepEqual(blocked([[9, Buffer.alloc(0)]]), ['NonTransferableExtension']);
  assert.deepEqual(blocked([[26, Buffer.concat([key, Buffer.from([0])])]]), ['PausableExtension']);
  assert.deepEqual(blocked([[6, Buffer.from([2])]]), ['DefaultFrozenExtension']);
  assert.deepEqual(blocked([[6, Buffer.from([1])]]), [null]);
  // a fee extension is harmless only with no fee and nobody able to set one
  assert.deepEqual(blocked([[1, feeConfig(() => undefined)]]), [null]);
  assert.deepEqual(blocked([[1, feeConfig((b) => b.writeUInt16LE(100, 106))]]), ['TransferFeeExtension']);
  assert.deepEqual(blocked([[1, feeConfig((b) => b.writeUInt16LE(100, 88))]]), ['TransferFeeExtension']);
  assert.deepEqual(blocked([[1, feeConfig((b) => key.copy(b, 0))]]), ['TransferFeeExtension']);
  assert.deepEqual(blocked([[1, Buffer.alloc(50)]]), ['TransferFeeExtension']);

  // every error named here exists in the program
  const errors = readFileSync(new URL('../../programs/guard/src/errors.rs', import.meta.url), 'utf8');
  for (const name of ['PermanentDelegateExtension', 'TransferHookExtension', 'TransferFeeExtension', 'NonTransferableExtension', 'PausableExtension', 'DefaultFrozenExtension']) {
    assert.ok(errors.includes(`${name},`), name);
  }
});

test('accounts that are not mints are refused', () => {
  assert.equal(parseMint('11111111111111111111111111111111', mintData()), null); // wrong owner
  assert.equal(parseMint(TOKEN_PROGRAM, Buffer.alloc(165)), null); // a token account
  assert.equal(parseMint(TOKEN_PROGRAM, Buffer.alloc(82)), null); // not initialised
  assert.equal(parseMint(TOKEN_PROGRAM, mintData({ extensions: [[12, Buffer.alloc(32, 1)]] })), null); // extensions need Token-2022
});
