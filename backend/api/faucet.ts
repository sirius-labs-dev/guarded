import { HttpError } from '../src/config.js';
import { claim } from '../src/faucet.js';
import { json, readJson, route } from '../src/http.js';

/**
 * POST /api/faucet  { "address": "<wallet>" }
 * Judge mode, devnet only: a little devnet SOL for fees (once per wallet) and demo quote
 * tokens to spend in the demo pools.
 */
export const POST = route(async (request) => {
  const body = await readJson(request, 500);
  if (typeof body?.address !== 'string') throw new HttpError(400, 'send { "address": "<wallet address>" }');
  const caller = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null;
  return json(await claim(body.address, caller));
});
