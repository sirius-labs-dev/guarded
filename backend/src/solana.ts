// The few Solana RPC reads the backend needs, as plain JSON-RPC calls.

import { config, HttpError, type Cluster } from './config.js';

/** One JSON-RPC call. Throws an HttpError when the RPC does not answer or reports an error. */
export async function rpc(cluster: Cluster, method: string, params: unknown[]): Promise<any> {
  let response: Response;
  try {
    response = await fetch(config.rpcUrl(cluster), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new HttpError(504, `the Solana ${cluster} RPC did not answer in time`);
  }
  const body: any = await response.json().catch(() => null);
  if (!response.ok || !body || body.error) {
    const detail = typeof body?.error?.message === 'string' ? `: ${body.error.message.slice(0, 200)}` : '';
    throw new HttpError(502, `the Solana ${cluster} RPC failed (${method})${detail}`);
  }
  return body.result;
}

const slots = new Map<Cluster, { at: number; slot: number }>();

/** The current confirmed slot. Reused for one second. */
export async function getSlot(cluster: Cluster): Promise<number> {
  const hit = slots.get(cluster);
  if (hit && Date.now() - hit.at < 1_000) return hit.slot;
  const slot = Number(await rpc(cluster, 'getSlot', [{ commitment: 'confirmed' }]));
  slots.set(cluster, { at: Date.now(), slot });
  return slot;
}

const accounts = new Map<string, { at: number; value: { owner: string; data: Buffer } | null }>();

/** One account's owner and data; null when it does not exist. Reused for `ttlMs`. */
export async function getAccount(cluster: Cluster, address: string, ttlMs = 60_000): Promise<{ owner: string; data: Buffer } | null> {
  const key = `${cluster}:${address}`;
  const hit = accounts.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const result = await rpc(cluster, 'getAccountInfo', [address, { encoding: 'base64', commitment: 'confirmed' }]);
  const value = result.value ? { owner: String(result.value.owner), data: Buffer.from(result.value.data[0], 'base64') } : null;
  if (accounts.size > 500) accounts.clear();
  accounts.set(key, { at: Date.now(), value });
  return value;
}

/** For tests. */
export function clearSolanaCache() {
  accounts.clear();
  slots.clear();
}

/** Token balances (smallest units) of token accounts; null where the account is missing. */
export async function getTokenBalances(cluster: Cluster, accounts: string[]): Promise<(bigint | null)[]> {
  const out: (bigint | null)[] = [];
  for (let i = 0; i < accounts.length; i += 100) {
    const result = await rpc(cluster, 'getMultipleAccounts', [accounts.slice(i, i + 100), { encoding: 'base64', commitment: 'confirmed' }]);
    for (const account of result.value) {
      const data = account ? Buffer.from(account.data[0], 'base64') : null;
      out.push(data && data.length >= 72 ? data.readBigUInt64LE(64) : null);
    }
  }
  return out;
}
