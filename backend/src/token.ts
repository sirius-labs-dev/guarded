// Loads what CoinGecko knows about a token and the SOL pool it trades in, plus the
// token's mint account from the chain. The report and the attestor both start from
// this, so they describe the same data.

import { coingecko, type CoinGeckoResponse } from './coingecko.js';
import { HttpError, WSOL } from './config.js';
import { readMint, type MintFacts } from './mint.js';

const NETWORK = '/onchain/networks/solana';

export type Candle = { t: number; close: number };

export type TokenData = {
  mint: string;
  /** GET /onchain/networks/solana/tokens/{mint}/info */
  info: CoinGeckoResponse;
  /** GET /onchain/networks/solana/pools/{pool}; null when the token has no SOL pool. */
  pool: CoinGeckoResponse | null;
  poolAddress: string | null;
  /** Which side of the pool the token is on. */
  side: 'base' | 'quote' | null;
  /** True when the caller passed a pool address and the token was found through it. */
  resolvedFromPool: boolean;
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
  if (!poolAddress) return { mint, info, pool: null, poolAddress: null, side: null, resolvedFromPool: false };
  const detail = await coingecko(`${NETWORK}/pools/${poolAddress}`, 5_000);
  const side = sideOf(detail.json.data, mint);
  if (!side) throw new HttpError(400, 'that pool does not pair this token with SOL');
  return { mint, info, pool: detail, poolAddress, side, resolvedFromPool: false };
}

/** The token's price in SOL in its pool, and the token's decimals; null when CoinGecko has no usable figure. */
export function poolPrice(data: TokenData): { priceSol: number; decimals: number } | null {
  if (!data.pool || !data.side) return null;
  const pool = data.pool.json.data.attributes;
  const priceSol = Number(data.side === 'base' ? pool.base_token_price_native_currency : pool.quote_token_price_native_currency);
  const decimals = Number(data.info.json.data.attributes.decimals);
  return priceSol > 0 && Number.isInteger(decimals) ? { priceSol, decimals } : null;
}

/**
 * Like loadToken, for an address that came from a person: links shared from DEX sites
 * often carry the pool's address instead of the token's. When CoinGecko does not know
 * the address as a token but knows it as a SOL pool, the pool's token is loaded.
 */
export async function loadTokenOrPool(address: string): Promise<TokenData> {
  try {
    return await loadToken(address);
  } catch (e) {
    if (!(e instanceof HttpError) || e.status !== 404) throw e;
    const detail = await coingecko(`${NETWORK}/pools/${address}`, 5_000).catch(() => null);
    if (!detail) throw e;
    const base = tokenOf(detail.json.data?.relationships?.base_token);
    const quote = tokenOf(detail.json.data?.relationships?.quote_token);
    const mint = base === WSOL ? quote : quote === WSOL ? base : null;
    if (!mint) throw new HttpError(400, 'that address is a pool that does not trade against SOL');
    return { ...(await loadToken(mint, address)), resolvedFromPool: true };
  }
}

/** Hourly closing prices in USD for the last 24 hours, oldest first. Empty when unavailable. */
export async function loadChart(data: TokenData): Promise<Candle[]> {
  if (!data.poolAddress) return [];
  try {
    const { json } = await coingecko(`${NETWORK}/pools/${data.poolAddress}/ohlcv/hour?limit=24&token=${data.side === 'quote' ? 'quote' : 'base'}`, 60_000);
    const list: unknown[][] = json.data?.attributes?.ohlcv_list ?? [];
    return list
      .map((c) => ({ t: Number(c[0]), close: Number(c[4]) }))
      .filter((c) => Number.isFinite(c.t) && c.close > 0)
      .sort((a, b) => a.t - b.t);
  } catch {
    return [];
  }
}

/** The mint account on mainnet, where the token CoinGecko describes lives. */
export const loadMintFacts = (mint: string): Promise<MintFacts | null> => readMint('mainnet', mint);
