import { HttpError } from '../src/config.js';
import { json, route } from '../src/http.js';
import { getStore } from '../src/store.js';

/** GET /api/alerts?id=<id>[&since=<ms timestamp>]: the alarms raised for this installation. */
export const GET = route(async (_request, url) => {
  const id = url.searchParams.get('id');
  if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) throw new HttpError(400, 'id is missing');
  const since = Number(url.searchParams.get('since') ?? 0) || 0;
  return json({ alerts: await getStore().alerts(id, since) });
});
