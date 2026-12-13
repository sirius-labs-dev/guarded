import { attest } from '../src/attestor.js';
import { isAddress } from '../src/base58.js';
import { CLUSTERS, HttpError, type Cluster } from '../src/config.js';
import { json, route } from '../src/http.js';

/**
 * GET /api/attest?mint=<token>&cluster=devnet|mainnet[&pool=<pool address>]
 * The signed 80-byte CoinGecko snapshot for a guarded transaction, with the raw
 * CoinGecko responses it was made from.
 */
export const GET = route(async (_request, url) => {
  const mint = url.searchParams.get('mint');
  const pool = url.searchParams.get('pool') ?? undefined;
  const cluster = (url.searchParams.get('cluster') ?? 'mainnet') as Cluster;
  if (!isAddress(mint)) throw new HttpError(400, 'mint must be a Solana token address');
  if (pool !== undefined && !isAddress(pool)) throw new HttpError(400, 'pool must be a Solana address');
  if (!CLUSTERS.includes(cluster)) throw new HttpError(400, 'cluster must be mainnet or devnet');
  return json(await attest({ mint, pool, cluster }));
});
