// Test helpers: canned CoinGecko and Solana RPC answers instead of the network.

import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const MINT = '8Jx8AAHj86wbQgUTjGuj6GTTL5Ps3cqxKRTvpaJApump';
export const POOL = 'DRAf8QxQY86h7yeHdo9GytXAF6GoTTT8oZjknwXV6dCS';
export const SLOT = 1_000_000;
export const TEST_KEY = 'test-coingecko-key';

export const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8');

/** Environment for the code under test. Call before the first import that reads config. */
export function testEnv() {
  process.env.COINGECKO_API_KEY = TEST_KEY;
  process.env.ATTESTOR_SECRET_DEVNET ??= randomBytes(32).toString('hex');
  delete process.env.ATTESTOR_SECRET_MAINNET;
}

export type Call = { url: string; headers: Record<string, string>; body?: any };

/**
 * Replaces global fetch. `coingecko` maps a path fragment to a response body (or a
 * status code); Solana RPC calls get `SLOT` and `balances`.
 */
export function stubNetwork(
  coingecko: Record<string, string | number>,
  balances: (bigint | null)[] = [],
  accounts: Record<string, { owner: string; data: Buffer }> = {},
) {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: any, init: any = {}) => {
    const url = String(input);
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ url, headers: { ...(init.headers ?? {}) }, body });
    if (body?.method === 'getSlot') return Response.json({ jsonrpc: '2.0', id: 1, result: SLOT });
    if (body?.method === 'getAccountInfo') {
      const account = accounts[body.params[0]];
      const value = account ? { owner: account.owner, data: [account.data.toString('base64'), 'base64'] } : null;
      return Response.json({ jsonrpc: '2.0', id: 1, result: { value } });
    }
    if (body?.method === 'getMultipleAccounts') {
      const value = balances.map((amount) => {
        if (amount === null) return null;
        const data = Buffer.alloc(165);
        data.writeBigUInt64LE(amount, 64);
        return { data: [data.toString('base64'), 'base64'] };
      });
      return Response.json({ jsonrpc: '2.0', id: 1, result: { value } });
    }
    const match = Object.keys(coingecko)
      .sort((a, b) => b.length - a.length)
      .find((fragment) => url.includes(fragment));
    if (!match) return new Response('{"errors":[{"status":"404"}]}', { status: 404 });
    const answer = coingecko[match];
    return typeof answer === 'number' ? new Response('{}', { status: answer }) : new Response(answer, { status: 200 });
  }) as typeof fetch;
  return calls;
}

export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

/** Mint account data. `extensions` are [type id, value bytes] pairs (Token-2022 only). */
export function mintData(options: { mintAuthority?: boolean; freezeAuthority?: boolean; decimals?: number; extensions?: [number, Buffer][] } = {}): Buffer {
  const base = Buffer.alloc(82);
  if (options.mintAuthority) base.writeUInt32LE(1, 0);
  base[44] = options.decimals ?? 6;
  base[45] = 1;
  if (options.freezeAuthority) base.writeUInt32LE(1, 46);
  if (!options.extensions) return base;
  const tlv = options.extensions.map(([id, value]) => {
    const head = Buffer.alloc(4);
    head.writeUInt16LE(id, 0);
    head.writeUInt16LE(value.length, 2);
    return Buffer.concat([head, value]);
  });
  return Buffer.concat([base, Buffer.alloc(83), Buffer.from([1]), ...tlv]);
}

/** The usual three CoinGecko answers for MINT, with optional edits to the parsed JSON. */
export function tokenFixtures(edit: { info?: (attributes: any) => void; pool?: (data: any) => void } = {}) {
  const info = JSON.parse(fixture('token-info'));
  const pool = JSON.parse(fixture('pool'));
  edit.info?.(info.data.attributes);
  edit.pool?.(pool.data);
  return {
    [`/tokens/${MINT}/info`]: edit.info ? JSON.stringify(info) : fixture('token-info'),
    [`/tokens/${MINT}/pools`]: fixture('token-pools'),
    [`/pools/${POOL}`]: edit.pool ? JSON.stringify(pool) : fixture('pool'),
  };
}
