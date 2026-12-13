import { isAddress } from '../src/base58.js';
import { HttpError } from '../src/config.js';
import { json, route } from '../src/http.js';
import { buildReport } from '../src/report.js';
import { loadToken } from '../src/token.js';

/** GET /api/report?mint=<token address>: the plain-language CoinGecko risk report. */
export const GET = route(async (_request, url) => {
  const mint = url.searchParams.get('mint');
  if (!isAddress(mint)) throw new HttpError(400, 'mint must be a Solana token address');
  return json(buildReport(await loadToken(mint)), { cache: 'public, s-maxage=15, stale-while-revalidate=30' });
});
