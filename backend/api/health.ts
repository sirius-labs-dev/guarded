import { attestor, CLUSTERS } from '../src/config.js';
import { json, route } from '../src/http.js';

/** GET /api/health: is the backend configured? Shows public keys only. */
export const GET = route(() =>
  json({
    ok: true,
    service: 'guarded-backend',
    coingeckoKeyConfigured: !!process.env.COINGECKO_API_KEY,
    attestors: Object.fromEntries(CLUSTERS.map((c) => [c, attestor(c)?.address ?? null])),
    time: new Date().toISOString(),
  }),
);
