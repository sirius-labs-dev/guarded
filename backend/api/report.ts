import { isAddress } from '../src/base58.js';
import { HttpError } from '../src/config.js';
import { json, route } from '../src/http.js';
import { COINGECKO_LIMIT } from '../src/limits.js';
import { buildReport } from '../src/report.js';
import { loadChart, loadMintFacts, loadTokenOrPool } from '../src/token.js';

/**
 * GET /api/report?mint=<token address>: the plain-language CoinGecko risk report.
 * A pool address is accepted too (links shared from DEX sites often carry one); the
 * report is then for the token that pool trades, and `mint` in the answer names it.
 */
export const GET = route(async (_request, url) => {
  const address = url.searchParams.get('mint');
  if (!isAddress(address)) throw new HttpError(400, 'mint must be a Solana token address');
  const data = await loadTokenOrPool(address);
  const [mint, chart] = await Promise.all([loadMintFacts(data.mint), loadChart(data)]);
  return json(buildReport(data, { mint, chart }), { cache: 'public, s-maxage=15, stale-while-revalidate=30' });
}, COINGECKO_LIMIT);
