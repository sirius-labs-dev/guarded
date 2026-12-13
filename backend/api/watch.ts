import { isAddress } from '../src/base58.js';
import { CLUSTERS, HttpError } from '../src/config.js';
import { json, readJson, route } from '../src/http.js';
import { WATCH_LIMIT } from '../src/limits.js';
import { isExpoPushToken } from '../src/push.js';
import { getStore, type Watch } from '../src/store.js';
import { defaultWatcherOptions } from '../src/watcher.js';

const validId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(id);

/**
 * POST /api/watch  { id, pushToken?, watches: [{ cluster, mint, symbol?, quoteVault? }] }
 * Replaces the tokens this installation wants a rug alarm for. `id` is a random string
 * the app makes up once; no wallet address is sent. The answer says what counts as a rug.
 */
export const POST = route(async (request) => {
  const body = await readJson(request);
  if (!validId(body.id)) throw new HttpError(400, 'id must be 16 to 64 letters, digits, - or _');
  if (body.pushToken !== undefined && !isExpoPushToken(body.pushToken)) throw new HttpError(400, 'pushToken must be an Expo push token');
  if (!Array.isArray(body.watches) || body.watches.length > 50) throw new HttpError(400, 'watches must be a list of at most 50 tokens');
  const watches: Watch[] = body.watches.map((w: any) => {
    if (!CLUSTERS.includes(w?.cluster) || !isAddress(w.mint)) throw new HttpError(400, 'each watch needs a cluster and a mint');
    if (w.quoteVault !== undefined && (w.cluster !== 'devnet' || !isAddress(w.quoteVault))) throw new HttpError(400, 'quoteVault is a devnet pool vault address');
    if (w.cluster === 'devnet' && !w.quoteVault) throw new HttpError(400, 'a devnet watch needs the demo pool quoteVault');
    const symbol = typeof w.symbol === 'string' ? w.symbol.replace(/[^\w $.-]/g, '').slice(0, 16) : undefined;
    return { cluster: w.cluster, mint: w.mint, symbol, quoteVault: w.quoteVault };
  });
  await getStore().put({ id: body.id, pushToken: body.pushToken, watches, updatedAt: Date.now() });
  // What the watcher treats as a rug, so the app can say it in the same words.
  const { liquidityDropPct, priceDropPct, windowMs } = defaultWatcherOptions();
  return json({ ok: true, watching: watches.length, rules: { liquidityDropPct, priceDropPct, windowSec: windowMs / 1000 } });
}, WATCH_LIMIT);

/** DELETE /api/watch?id=<id>: forget this installation. */
export const DELETE = route(async (_request, url) => {
  const id = url.searchParams.get('id');
  if (!validId(id)) throw new HttpError(400, 'id is missing');
  await getStore().remove(id);
  return json({ ok: true });
}, WATCH_LIMIT);
