// Runs the API handlers on a local port, without Vercel:  npm run dev

import { createServer } from 'node:http';

import { loadLocalEnv } from './local-env.js';

loadLocalEnv();

type Module = Record<string, ((request: Request) => Promise<Response>) | undefined>;
const routes: Record<string, () => Promise<Module>> = {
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

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`);
  const load = routes[url.pathname];
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const method = req.method ?? 'GET';
  const handler = load ? (await load())[method === 'OPTIONS' ? 'GET' : method] : undefined;
  let response: Response;
  if (!load) response = new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
  else if (!handler) response = new Response(JSON.stringify({ error: 'method not allowed' }), { status: 405 });
  else {
    response = await handler(
      new Request(url, { method, headers: req.headers as Record<string, string>, body: chunks.length ? Buffer.concat(chunks) : undefined }),
    );
  }
  const headers: Record<string, string> = {};
  response.headers.forEach((value, name) => (headers[name] = value));
  res.writeHead(response.status, headers);
  res.end(Buffer.from(await response.arrayBuffer()));
  console.log(`${method} ${url.pathname} ${response.status}`);
}).listen(port, () => console.log(`guarded backend on http://localhost:${port}`));
