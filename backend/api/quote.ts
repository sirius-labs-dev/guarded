import { isAddress } from '../src/base58.js';
import { HttpError } from '../src/config.js';
import { json, route } from '../src/http.js';
import { COINGECKO_LIMIT } from '../src/limits.js';
import { findScenario } from '../src/judge.js';
import { parseAmount, quote, type Side } from '../src/quote.js';

/**
 * GET /api/quote?mint=<token>&amount=<smallest units in>&side=buy|sell
 * GET /api/quote?scenario=<id>&amount=...&side=...        (judge mode)
 * What the swap would get on the real token's mainnet market: Jupiter's live quote, or
 * CoinGecko's pool price when Jupiter cannot quote. A judge-mode scenario may make its
 * demo pool fill worse than that on purpose (`skewBps`).
 */
export const GET = route(async (_request, url) => {
  const side = (url.searchParams.get('side') ?? 'buy') as Side;
  if (side !== 'buy' && side !== 'sell') throw new HttpError(400, 'side must be buy or sell');
  const amount = parseAmount(url.searchParams.get('amount'));
  const scenarioId = url.searchParams.get('scenario');
  if (scenarioId) {
    const scenario = findScenario(scenarioId);
    return json({ ...(await quote(scenario.realMint, side, amount, scenario.priceSkewBps)), scenario: scenario.id });
  }
  const mint = url.searchParams.get('mint');
  if (!isAddress(mint)) throw new HttpError(400, 'mint must be a Solana token address');
  return json(await quote(mint, side, amount));
}, COINGECKO_LIMIT);
