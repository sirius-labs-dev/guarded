// Small helpers shared by the API handlers (standard Request in, Response out).

import { HttpError } from './config.js';
import { callerOf, countRequest, type Limit } from './limits.js';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
  'access-control-allow-headers': 'content-type',
};

export function json(body: unknown, init: { status?: number; cache?: string } = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': init.cache ?? 'no-store', ...CORS },
  });
}

type Handler = (request: Request, url: URL) => Promise<Response> | Response;

/**
 * Wraps a handler: answers CORS pre-flight, applies the endpoint's per-caller request
 * limit and turns errors into JSON.
 */
export function route(handler: Handler, limit?: Limit): (request: Request) => Promise<Response> {
  return async (request) => {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    try {
      if (limit) countRequest(limit, callerOf(request));
      return await handler(request, new URL(request.url));
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, { status: e.status });
      console.error('unhandled error:', e instanceof Error ? e.message : e);
      return json({ error: 'internal error' }, { status: 500 });
    }
  };
}

export async function readJson(request: Request, maxBytes = 20_000): Promise<any> {
  const text = await request.text();
  if (text.length > maxBytes) throw new HttpError(413, 'request body too large');
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'the request body must be JSON');
  }
}
