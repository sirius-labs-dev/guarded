import { attest } from '../src/attestor.js';
import { isAddress } from '../src/base58.js';
import { CLUSTERS, HttpError, type Cluster } from '../src/config.js';
import { json, route } from '../src/http.js';
import { COINGECKO_LIMIT } from '../src/limits.js';
import { findScenario } from '../src/judge.js';

/**
 * GET /api/attest?mint=<token>&cluster=mainnet[&pool=<pool address>]
 * GET /api/attest?cluster=devnet&scenario=<id>                        (judge mode)
 * The signed 80-byte CoinGecko snapshot for a guarded transaction, with the raw
 * CoinGecko responses it was made from.
 *
 * On devnet the snapshot is for a judge-mode scenario: it carries the real token's
 * CoinGecko figures and names the token's devnet mirror. The mirror's address is taken
 * from the registry, never from the request, so the key cannot be made to sign for an
 * arbitrary mint.
 */
export const GET = route(async (_request, url) => {
  const mint = url.searchParams.get('mint');
  const pool = url.searchParams.get('pool') ?? undefined;
  const cluster = (url.searchParams.get('cluster') ?? 'mainnet') as Cluster;
  if (!CLUSTERS.includes(cluster)) throw new HttpError(400, 'cluster must be mainnet or devnet');

  if (cluster === 'devnet') {
    const scenarioId = url.searchParams.get('scenario');
    if (!scenarioId) throw new HttpError(400, 'on devnet, name a judge-mode scenario: scenario=<id> (see /api/scenarios)');
    const scenario = findScenario(scenarioId);
    if (mint !== null && mint !== scenario.realMint) throw new HttpError(400, 'mint is not the token of this scenario');
    const signed = await attest({ mint: scenario.realMint, cluster, attestedMint: scenario.mirrorMint });
    return json({ ...signed, scenario: scenario.id });
  }

  if (!isAddress(mint)) throw new HttpError(400, 'mint must be a Solana token address');
  if (pool !== undefined && !isAddress(pool)) throw new HttpError(400, 'pool must be a Solana address');
  return json(await attest({ mint, pool, cluster }));
}, COINGECKO_LIMIT);
