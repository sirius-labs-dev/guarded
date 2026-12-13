// Loads what CoinGecko knows about a token and the SOL pool it trades in. The report
// and the attestor both start from this, so they describe the same data.

import { coingecko, type CoinGeckoResponse } from './coingecko.js';
import { HttpError, WSOL } from './config.js';

const NETWORK = '/onchain/networks/solana';

export type TokenData = {
  mint: string;
  /** GET /onchain/networks/solana/tokens/{mint}/info */
  info: CoinGeckoResponse;
  /** GET /onchain/networks/solana/pools/{pool}; null when the token has no SOL pool. */
  pool: CoinGeckoResponse | null;
  poolAddress: string | null;
  /** Which side of the pool the token is on. */
  side: 'base' | 'quote' | null;
};

const tokenOf = (relationship: any): string => String(relationship?.data?.id ?? '').replace(/^solana_/, '');

function sideOf(pool: any, mint: string): 'base' | 'quote' | null {
  const base = tokenOf(pool?.relationships?.base_token);
  const quote = tokenOf(pool?.relationships?.quote_token);
  if (base === mint && quote === WSOL) return 'base';
  if (quote === mint && base === WSOL) return 'quote';
  return null;
}

/** The token's SOL pool with the largest reserve, or null. */
export async function findSolPool(mint: string): Promise<string | null> {
  const { json } = await coingecko(`${NETWORK}/tokens/${mint}/pools?page=1`, 30_000);
  const pools = (json.data ?? [])
    .filter((p: any) => sideOf(p, mint))
    .sort((a: any, b: any) => Number(b.attributes.reserve_in_usd ?? 0) - Number(a.attributes.reserve_in_usd ?? 0));
  return pools[0]?.attributes?.address ?? null;
}

/**
 * @param pool the pool the trade will go through, when the caller knows it (from the swap
 *   route). Without it the token's largest SOL pool is used.
 */
export async function loadToken(mint: string, pool?: string): Promise<TokenData> {
  const [info, poolAddress] = await Promise.all([
    coingecko(`${NETWORK}/tokens/${mint}/info`, 30_000),
    pool ? Promise.resolve(pool) : findSolPool(mint),
  ]);
  if (!poolAddress) return { mint, info, pool: null, poolAddress: null, side: null };
  const detail = await coingecko(`${NETWORK}/pools/${poolAddress}`, 5_000);
  const side = sideOf(detail.json.data, mint);
  if (!side) throw new HttpError(400, 'that pool does not pair this token with SOL');
  return { mint, info, pool: detail, poolAddress, side };
}
