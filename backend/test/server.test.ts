// The real server process, asked over HTTP: which paths it answers, and with what.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer, type AddressInfo } from 'node:net';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { TEST_KEY, testEnv } from './helpers.js';

testEnv();

const freePort = await new Promise<number>((resolve) => {
  const probe = createServer();
  probe.listen(0, () => {
    const { port } = probe.address() as AddressInfo;
    probe.close(() => resolve(port));
  });
});

// Started in an empty folder, so a developer's own .env.local plays no part.
const folder = mkdtempSync(join(tmpdir(), 'guarded-server-'));
const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
const child = spawn(process.execPath, ['--import', tsx, fileURLToPath(new URL('../src/server.ts', import.meta.url))], {
  cwd: folder,
  env: { ...process.env, PORT: String(freePort), WATCH_STORE_FILE: join(folder, 'store.json') },
  stdio: ['ignore', 'pipe', 'inherit'],
});
after(async () => {
  child.kill('SIGTERM');
  if (child.exitCode === null) await once(child, 'exit');
});
await new Promise<void>((resolve, reject) => {
  child.once('exit', (code) => reject(new Error(`the server stopped before listening (exit ${code})`)));
  child.stdout.on('data', (chunk: Buffer) => chunk.toString().includes(`on port ${freePort}`) && resolve());
});

const ask = (path: string, init?: RequestInit) => fetch(`http://127.0.0.1:${freePort}${path}`, init);
const backendVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version as string;

test('GET / says what this service is, with fixed text only', async () => {
  const response = await ask('/');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /^application\/json/);
  const text = await response.text();
  assert.deepEqual(JSON.parse(text), {
    service: 'guarded-backend',
    version: backendVersion,
    description: 'Guarded backend — devnet judge mode',
    repository: 'https://github.com/sirius-labs-dev/guarded',
    release: 'https://github.com/sirius-labs-dev/guarded/releases/latest',
    health: '/api/health',
  });
  // The same bytes every time: nothing in it depends on the moment or on the process.
  assert.equal(await (await ask('/')).text(), text);
});

test('GET / carries no secret, no key and nothing about the host', async () => {
  const text = await (await ask('/')).text();
  assert.ok(!text.includes(TEST_KEY), 'the CoinGecko key');
  assert.ok(!text.includes(process.env.ATTESTOR_SECRET_DEVNET!), 'the attestor secret');
  // No Solana address or key (base58, 32 characters or more) and no long hex string.
  assert.doesNotMatch(text, /[1-9A-HJ-NP-Za-km-z]{32,}/);
  assert.doesNotMatch(text, /[0-9a-f]{32,}/i);
  for (const fact of [hostname(), process.version, process.platform, String(freePort), folder, process.env.HOME ?? folder]) {
    assert.ok(!text.includes(fact), `"${fact}" is in the answer`);
  }
  assert.doesNotMatch(text, /uptime|"time"|env|node|port|secret|token|key/i);
});

test('the server answers the health path, and nothing it does not know', async () => {
  const health = await ask('/api/health');
  assert.equal(health.status, 200);
  assert.equal((await health.json()).ok, true);

  const missing = await ask('/no-such-path');
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: 'not found' });

  const wrongMethod = await ask('/', { method: 'POST', body: '{}' });
  assert.equal(wrongMethod.status, 405);
});
