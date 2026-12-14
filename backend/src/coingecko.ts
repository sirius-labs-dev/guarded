// The only place that talks to CoinGecko. The key stays on the server: it is sent in a
// header and never logged or returned.

import { config, coingeckoKey, HttpError } from './config.js';

type Cached = { at: number; text: string };
const cache = new Map<string, Cached>();
const MAX_ENTRIES = 500;

export type CoinGeckoResponse = { path: string; text: string; json: any };

/**
 * GET a CoinGecko path (starting with "/"). Successful answers are kept in memory for
 * `ttlMs`, which also keeps repeated report views from spending API credits.
 */
export async function coingecko(path: string, ttlMs = 15_000): Promise<CoinGeckoResponse> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttlMs) return { path, text: hit.text, json: JSON.parse(hit.text) };

  let response: Response;
  try {
    response = await fetch(config.coingeckoBase() + path, {
      headers: { 'x-cg-pro-api-key': coingeckoKey(), accept: 'application/json' },
      signal: AbortSignal.timeout(8_000),
    });
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(504, 'CoinGecko did not answer in time');
  }
  if (!response.ok && response.status !== 404) {
    // Status and path only: the path carries no key (the key is a header), and the query is
    // dropped so the log holds no addresses. Lets the host's log tell a 429 from a key problem.
    console.log(`coingecko: ${response.status} on ${path.split('?')[0].replace(/\/[1-9A-HJ-NP-Za-km-z]{32,44}/g, '/<addr>')}`);
  }
  if (response.status === 404) throw new HttpError(404, 'CoinGecko has no data for this address');
  if (response.status === 429) throw new HttpError(503, 'CoinGecko rate limit reached, try again in a moment');
  if (!response.ok) throw new HttpError(502, `CoinGecko answered ${response.status}`);

  const text = await response.text();
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    throw new HttpError(502, 'CoinGecko sent an unreadable answer');
  }
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
  cache.set(path, { at: Date.now(), text });
  return { path, text, json };
}

/** For tests. */
export function clearCoinGeckoCache() {
  cache.clear();
}
