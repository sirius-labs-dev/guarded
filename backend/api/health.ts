import { attestor, CLUSTERS } from '../src/config.js';
import { json, route } from '../src/http.js';
import { status } from '../src/status.js';

/** GET /api/health: is the backend configured? Shows public keys only. */
export const GET = route(() =>
  json({
    ok: true,
    service: 'guarded-backend',
    coingeckoKeyConfigured: !!process.env.COINGECKO_API_KEY,
    attestors: Object.fromEntries(CLUSTERS.map((c) => [c, attestor(c)?.address ?? null])),
    /** Is the rug-alarm watcher running inside this process? */
    watcher: status.watcher,
    /** Seconds since this process started; small right after a free host woke it up. */
    uptimeSec: Math.round((Date.now() - status.startedAt) / 1000),
    time: new Date().toISOString(),
  }),
);
