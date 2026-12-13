import { attestor } from '../src/config.js';
import { json, route } from '../src/http.js';
import { LIGHT_LIMIT } from '../src/limits.js';
import { getRegistry, operatorKeypair } from '../src/judge.js';

/**
 * GET /api/scenarios
 * Judge mode: the devnet mirror tokens and demo pools a judge can try the guard on, the
 * demo quote token, and the attestor key a devnet rules account has to name.
 * Public addresses only.
 */
export const GET = route(() => {
  const registry = getRegistry();
  return json(
    {
      ...registry,
      ready: !!registry.operator && !!registry.quote && registry.scenarios.length > 0,
      attestor: attestor('devnet')?.address ?? null,
      faucetEnabled: !!registry.operator && operatorKeypair()?.publicKey.toBase58() === registry.operator,
    },
    { cache: 'public, max-age=30' },
  );
}, LIGHT_LIMIT);
