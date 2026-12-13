// The backend as one long-running process.
//
//   npm run dev     the API handlers on a local port
//   npm start       the same, plus the rug-alarm watcher inside this process: what a host
//                   with a single free instance runs (see render.yaml)

import { createServer } from 'node:http';

import { coingeckoKey } from './config.js';
import { loadLocalEnv } from './local-env.js';
import { status } from './status.js';
import { getStore } from './store.js';
import { defaultWatcherOptions, Watcher } from './watcher.js';

loadLocalEnv();

type Module = Record<string, ((request: Request) => Promise<Response>) | undefined>;
const routes: Record<string, () => Promise<Module>> = {
  '/': () => import('../api/index.js'),
  '/api/health': () => import('../api/health.js'),
  '/api/report': () => import('../api/report.js'),
  '/api/attest': () => import('../api/attest.js'),
  '/api/watch': () => import('../api/watch.js'),
  '/api/alerts': () => import('../api/alerts.js'),
  '/api/scenarios': () => import('../api/scenarios.js'),
  '/api/quote': () => import('../api/quote.js'),
  '/api/faucet': () => import('../api/faucet.js'),
};

const port = Number(process.env.PORT ?? 8787);
const MAX_BODY_BYTES = 64_000;
/** Polled every few seconds by every open app; not worth a log line each. */
const QUIET = new Set(['/api/alerts', '/api/health']);
const answer = (statusCode: number, error: string) =>
  new Response(JSON.stringify({ error }), { status: statusCode, headers: { 'content-type': 'application/json; charset=utf-8' } });

// Keep running through anything unexpected. Only the message is printed, never an object.
process.on('unhandledRejection', (e) => console.error('unhandled:', e instanceof Error ? e.message : String(e)));

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`);
  const method = req.method ?? 'GET';
  let response: Response;
  try {
    const load = routes[url.pathname];
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk as Buffer);
    }
    const handler = load ? (await load())[method === 'OPTIONS' ? 'GET' : method] : undefined;
    if (!load) response = answer(404, 'not found');
    else if (!handler) response = answer(405, 'method not allowed');
    else if (size > MAX_BODY_BYTES) response = answer(413, 'request body too large');
    else {
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
      response = await handler(new Request(url, { method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined }));
    }
  } catch (e) {
    console.error('request failed:', e instanceof Error ? e.message : String(e));
    response = answer(500, 'internal error');
  }
  const headers: Record<string, string> = {};
  response.headers.forEach((value, name) => (headers[name] = value));
  res.writeHead(response.status, headers);
  res.end(Buffer.from(await response.arrayBuffer()));
  if (!QUIET.has(url.pathname) || response.status >= 400) console.log(`${method} ${url.pathname} ${response.status}`);
});

server.listen(port, () => console.log(`guarded backend on port ${port}`));

// ---------------------------------------------------------------- the watcher, in-process

let watcher: Watcher | undefined;

/**
 * The API and the watcher share this process's store, so no database is needed. The API
 * keeps answering when the watcher cannot start (no CoinGecko key, for one).
 */
async function startWatcher() {
  try {
    coingeckoKey();
    const options = defaultWatcherOptions();
    watcher = new Watcher(getStore(), options);
    await watcher.start();
    status.watcher = true;
    console.log(`watcher running: liquidity −${options.liquidityDropPct}% or price −${options.priceDropPct}% within ${options.windowMs / 1000} s raises an alert`);
    setInterval(() => console.log(`watcher: ${watcher!.streamMessages} CoinGecko messages, ${watcher!.alertsRaised} alerts`), 600_000).unref();
  } catch (e) {
    console.error('watcher not started:', e instanceof Error ? e.message : String(e));
  }
}

if (process.argv.includes('--watcher')) void startWatcher();

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    watcher?.stop();
    server.close(() => process.exit(0));
    // Open keep-alive connections must not hold the process past the host's patience.
    setTimeout(() => process.exit(0), 3_000).unref();
  });
}
