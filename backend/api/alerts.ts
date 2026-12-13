import { HttpError } from '../src/config.js';
import { json, route } from '../src/http.js';
import { LIGHT_LIMIT } from '../src/limits.js';
import { getStore } from '../src/store.js';

/**
 * GET /api/alerts?id=<id>[&since=<ms timestamp>]: the alarms raised for this installation.
 * `registered: false` means the backend no longer knows this installation (it restarted
 * without a persistent disk); the app then sends its watch list again.
 */
export const GET = route(async (_request, url) => {
  const id = url.searchParams.get('id');
  if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) throw new HttpError(400, 'id is missing');
  const since = Number(url.searchParams.get('since') ?? 0) || 0;
  const store = getStore();
  return json({ alerts: await store.alerts(id, since), registered: await store.has(id) });
}, LIGHT_LIMIT);
