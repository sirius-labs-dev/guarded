import packageJson from '../package.json' with { type: 'json' };
import { json, route } from '../src/http.js';

const REPOSITORY = 'https://github.com/sirius-labs-dev/guarded';

/**
 * GET /: what answers at this address, for someone who opens it in a browser. Fixed text
 * only: no key, and nothing about the host or its settings. `/api/health` has the live state.
 */
export const GET = route(() =>
  json({
    service: 'guarded-backend',
    version: packageJson.version,
    description: 'Guarded backend — devnet judge mode',
    repository: REPOSITORY,
    release: `${REPOSITORY}/releases/latest`,
    health: '/api/health',
  }),
);
