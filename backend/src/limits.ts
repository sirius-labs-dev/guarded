// Per-caller request limits, held in this process's memory.
//
// They reset when the process restarts, so they slow abuse down rather than stop it. The
// faucet's hard cap does not live here: it is read from the chain (see faucet.ts).

import { HttpError } from './config.js';

/**
 * The caller's network address, as the hosting platform reports it. A header that the
 * platform's own proxy writes comes first; the first entry of X-Forwarded-For comes last,
 * because on a proxy that appends to that header a client can put anything in front.
 */
export function callerOf(request: Request): string | null {
  for (const name of ['cf-connecting-ip', 'true-client-ip', 'x-real-ip']) {
    const value = request.headers.get(name)?.trim();
    if (value) return value.slice(0, 64);
  }
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded ? forwarded.slice(0, 64) : null;
}

export type Limit = { bucket: string; max: number; windowMs: number };

const hits = new Map<string, number[]>();
const MAX_KEYS = 20_000;

/** Counts one request against `limit` for this caller; throws 429 when the caller is over it. */
export function countRequest(limit: Limit, caller: string | null, now = Date.now()) {
  // No caller address means no proxy in front: a developer's own machine.
  if (!caller) return;
  const key = `${limit.bucket}:${caller}`;
  const times = (hits.get(key) ?? []).filter((t) => now - t < limit.windowMs);
  if (times.length >= limit.max) {
    hits.set(key, times);
    throw new HttpError(429, 'too many requests from this network; wait a minute');
  }
  times.push(now);
  // Re-inserted so the map's order is "least recently seen first" for the trim below.
  hits.delete(key);
  hits.set(key, times);
  while (hits.size > MAX_KEYS) hits.delete(hits.keys().next().value as string);
}

/** For tests. */
export function resetRequestLimits() {
  hits.clear();
}

const MINUTE = 60_000;
/** Endpoints that spend CoinGecko credits share one budget per caller. */
export const COINGECKO_LIMIT: Limit = { bucket: 'coingecko', max: 60, windowMs: MINUTE };
/** Cheap endpoints: generous, but not open-ended. */
export const LIGHT_LIMIT: Limit = { bucket: 'light', max: 120, windowMs: MINUTE };
export const WATCH_LIMIT: Limit = { bucket: 'watch', max: 30, windowMs: MINUTE };
export const FAUCET_LIMIT: Limit = { bucket: 'faucet', max: 10, windowMs: MINUTE };
