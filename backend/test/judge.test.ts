// Judge mode: scenario-bound devnet snapshots, quotes and the faucet's decisions.

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { beforeEach, test } from 'node:test';

import { MINT, stubNetwork, testEnv, tokenFixtures } from './helpers.js';

testEnv();
process.env.JUDGE_OPERATOR_SECRET = randomBytes(32).toString('hex');
const { clearCoinGeckoCache } = await import('../src/coingecko.js');
const { clearSolanaCache } = await import('../src/solana.js');
const { decodeBase58, encodeBase58 } = await import('../src/base58.js');
const { HttpError } = await import('../src/config.js');
const judge = await import('../src/judge.js');
const { applySkew, quote } = await import('../src/quote.js');
const faucet = await import('../src/faucet.js');
const attest = await import('../api/attest.js');
const quoteApi = await import('../api/quote.js');
const scenarios = await import('../api/scenarios.js');
const faucetApi = await import('../api/faucet.js');

const address = () => encodeBase58(randomBytes(32));
const MIRROR = address();
const OPERATOR = judge.operatorKeypair()!.publicKey.toBase58();
const QUOTE_MINT = address();

const scenario = (over: Partial<import('../src/judge.js').Scenario> = {}): import('../src/judge.js').Scenario => ({
  id: 'healthy',
  title: 'Healthy token',
  summary: 'Passes every rule.',
  expect: 'pass',
  expectedError: null,
  realMint: MINT,
  symbol: 'PENGUIN',
  name: 'Nietzschean Penguin',
  decimals: 6,
  mirrorMint: MIRROR,
  mirrorTokenProgram: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  pool: address(),
  poolBaseVault: address(),
  poolQuoteVault: address(),
  mirrorMintAuthorityLive: false,
  priceSkewBps: 0,
  ...over,
});

const registry = (list = [scenario(), scenario({ id: 'skewed', priceSkewBps: 3000, expect: 'reject', expectedError: 'PriceGapTooWide' })]) => ({
  cluster: 'devnet' as const,
  createdAt: '2026-12-13T00:00:00.000Z',
  guardProgram: 'A4LaXFyrQQ8pLhQN4WtfqD3A93izk8wxar34fC2x2TCQ',
  demoSwapProgram: '4LjMBPSSdkjbfYdSXrasM2uUPzdqxQnvQLnMwjRgp3gs',
  operator: OPERATOR,
  quote: { mint: QUOTE_MINT, symbol: 'dSOL', name: 'Demo SOL', decimals: 9 },
  faucet: { sol: 0.05, quote: 10 },
  scenarios: list,
});

const get = (path: string) => new Request(`http://localhost${path}`);

beforeEach(() => {
  clearCoinGeckoCache();
  clearSolanaCache();
  faucet.resetFaucetLimits();
  judge.setRegistry(registry());
});

test('a devnet snapshot names the mirror from the registry, whatever the request says', async () => {
  stubNetwork(tokenFixtures());
  const ok = await attest.GET(get('/api/attest?cluster=devnet&scenario=healthy'));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  const body = await ok.json();
  assert.equal(body.mint, MIRROR);
  assert.equal(body.dataMint, MINT);
  assert.equal(body.scenario, 'healthy');
  assert.equal(body.decimals, 6);
  const message = Buffer.from(body.message, 'base64');
  assert.equal(message.length, 80);
  assert.deepEqual(Uint8Array.from(message.subarray(0, 32)), decodeBase58(MIRROR));

  const other = address();
  const pushed = await attest.GET(get(`/api/attest?cluster=devnet&scenario=healthy&attestedMint=${other}&mirrorMint=${other}`));
  assert.equal((await pushed.json()).mint, MIRROR);
  assert.equal((await attest.GET(get(`/api/attest?cluster=devnet&scenario=healthy&mint=${other}`))).status, 400);
  assert.equal((await attest.GET(get('/api/attest?cluster=devnet&scenario=nope'))).status, 404);
});

test('before judge mode is set up, scenario endpoints say so', async () => {
  judge.setRegistry({ ...registry([]), operator: null, quote: null });
  assert.equal((await attest.GET(get('/api/attest?cluster=devnet&scenario=healthy'))).status, 503);
  const list = await (await scenarios.GET(get('/api/scenarios'))).json();
  assert.equal(list.ready, false);
  assert.deepEqual(list.scenarios, []);
});

test('GET /api/scenarios lists public addresses and the devnet attestor', async () => {
  const response = await scenarios.GET(get('/api/scenarios'));
  const text = await response.text();
  const body = JSON.parse(text);
  assert.equal(body.ready, true);
  assert.equal(body.faucetEnabled, true);
  assert.equal(body.scenarios.length, 2);
  assert.match(body.attestor, /^[1-9A-HJ-NP-Za-km-z]{43,44}$/);
  assert.ok(!text.includes(process.env.JUDGE_OPERATOR_SECRET!) && !text.includes(process.env.ATTESTOR_SECRET_DEVNET!));
});

test('a quote is Jupiter\'s when it answers, and a skewed scenario fills worse', async () => {
  const jupiter = JSON.stringify({ outAmount: '5000000000', priceImpactPct: '0.0012', routePlan: [{ swapInfo: { label: 'Pump.fun Amm' } }] });
  stubNetwork({ ...tokenFixtures(), '/swap/v1/quote': jupiter });
  const fair = await quote(MINT, 'buy', 100_000_000n);
  assert.equal(fair.source, 'jupiter');
  assert.equal(fair.outAmount, '5000000000');
  assert.deepEqual([fair.priceNum, fair.priceDen], ['100000000', '5000000000']);
  assert.deepEqual(fair.route, ['Pump.fun Amm']);
  assert.ok(Math.abs(fair.priceImpactPct! - 0.12) < 1e-9);
  assert.ok(Math.abs(fair.priceSol - 0.1 / 5000) < 1e-12);

  const skewed = await (await quoteApi.GET(get('/api/quote?scenario=skewed&amount=100000000&side=buy'))).json();
  assert.equal(skewed.skewBps, 3000);
  assert.equal(skewed.outAmount, String((5_000_000_000n * 10_000n) / 13_000n));
  assert.equal(skewed.priceNum, '100000000');

  const sell = await quote(MINT, 'sell', 5_000_000_000n);
  assert.deepEqual([sell.priceNum, sell.priceDen], ['5000000000', '5000000000']); // the stub answers the same outAmount
  assert.equal(applySkew(1000n, 0), 1000n);
});

test('without Jupiter, the quote is CoinGecko\'s pool price', async () => {
  stubNetwork({ ...tokenFixtures(), '/swap/v1/quote': 500 });
  const q = await quote(MINT, 'buy', 100_000_000n);
  assert.equal(q.source, 'coingecko');
  assert.deepEqual(q.route, []);
  // The same price the attestation carries: buying at it leaves no gap.
  const signed = await (await attest.GET(get('/api/attest?cluster=devnet&scenario=healthy'))).json();
  const executed = BigInt(q.inAmount) * BigInt(signed.fields.priceDen);
  const attested = BigInt(signed.fields.priceNum) * BigInt(q.outAmount);
  const gapBps = Number(((executed > attested ? executed - attested : attested - executed) * 10_000n) / attested);
  assert.ok(gapBps <= 1, `gap ${gapBps} bps`);
});

test('GET /api/quote validates its input', async () => {
  stubNetwork(tokenFixtures());
  for (const path of ['/api/quote?mint=nope&amount=1', `/api/quote?mint=${MINT}`, `/api/quote?mint=${MINT}&amount=-5`, `/api/quote?mint=${MINT}&amount=1.5`, `/api/quote?mint=${MINT}&amount=10&side=hold`]) {
    assert.equal((await quoteApi.GET(get(path))).status, 400, path);
  }
  assert.equal((await quoteApi.GET(get('/api/quote?scenario=nope&amount=10'))).status, 404);
});

test('the faucet gives SOL once and tops up demo tokens only when they run low', () => {
  const gift = { sol: 0.05, quote: 10 };
  const rich = 1_000_000_000n;
  const first = faucet.planClaim({ lamports: 0n, quoteBalance: null, faucetLamports: rich }, gift, 9);
  assert.deepEqual(first, { kind: 'first', lamports: 50_000_000n, quoteUnits: 10_000_000_000n });
  // A wallet that already has fee money keeps its own SOL.
  assert.equal(faucet.planClaim({ lamports: 60_000_000n, quoteBalance: null, faucetLamports: rich }, gift, 9).lamports, 0n);
  // A second claim never sends SOL.
  const again = faucet.planClaim({ lamports: 0n, quoteBalance: 400_000_000n, faucetLamports: rich }, gift, 9);
  assert.deepEqual(again, { kind: 'top-up', lamports: 0n, quoteUnits: 9_600_000_000n });
  const refused = (fn: () => unknown, status: number) =>
    assert.throws(fn, (e: unknown) => e instanceof HttpError && e.status === status);
  refused(() => faucet.planClaim({ lamports: 0n, quoteBalance: 5_000_000_000n, faucetLamports: rich }, gift, 9), 409);
  refused(() => faucet.planClaim({ lamports: 0n, quoteBalance: null, faucetLamports: 40_000_000n }, gift, 9), 503);
});

test('POST /api/faucet sends one transaction signed by the operator and refuses bad input', async () => {
  const post = (body: unknown) => new Request('http://localhost/api/faucet', { method: 'POST', body: JSON.stringify(body), headers: { 'x-forwarded-for': '203.0.113.7' } });
  assert.equal((await faucetApi.POST(post({}))).status, 400);
  assert.equal((await faucetApi.POST(post({ address: 'nope' }))).status, 400);

  const wallet = (await import('@solana/web3.js')).Keypair.generate().publicKey.toBase58();
  const sent: any[] = [];
  globalThis.fetch = (async (_url: any, init: any) => {
    const body = JSON.parse(init.body);
    const result = (value: unknown) => Response.json({ jsonrpc: '2.0', id: 1, result: value });
    if (body.method === 'getMultipleAccounts') return result({ value: [null, null, { lamports: 1_000_000_000, data: ['', 'base64'] }] });
    if (body.method === 'getLatestBlockhash') return result({ value: { blockhash: encodeBase58(randomBytes(32)), lastValidBlockHeight: 100 } });
    if (body.method === 'sendTransaction') {
      sent.push(body.params);
      return result('5'.repeat(88));
    }
    if (body.method === 'getSignatureStatuses') return result({ value: [{ confirmationStatus: 'confirmed', err: null }] });
    throw new Error(`unexpected ${body.method}`);
  }) as typeof fetch;

  const ok = await faucetApi.POST(post({ address: wallet }));
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.kind, 'first');
  assert.equal(body.sol, 0.05);
  assert.equal(body.quote, 10);
  assert.equal(sent.length, 1);
  const { Transaction } = await import('@solana/web3.js');
  const tx = Transaction.from(Buffer.from(sent[0][0], 'base64'));
  assert.equal(tx.feePayer!.toBase58(), OPERATOR);
  assert.equal(tx.instructions.length, 3); // SOL transfer, token account, mint
  assert.ok(tx.verifySignatures());
  // The same wallet, straight away: refused before anything is sent.
  assert.equal((await faucetApi.POST(post({ address: wallet }))).status, 429);
  assert.equal(sent.length, 1);

  // A program address is not a wallet.
  const { PublicKey, SystemProgram, Keypair } = await import('@solana/web3.js');
  const programAddress = PublicKey.findProgramAddressSync([Buffer.from('x')], SystemProgram.programId)[0].toBase58();
  assert.equal((await faucetApi.POST(post({ address: programAddress }))).status, 400);
  // A backend whose key is not the registry's operator does not act as the faucet.
  judge.setRegistry({ ...registry(), operator: address() });
  assert.equal((await faucetApi.POST(post({ address: Keypair.generate().publicKey.toBase58() }))).status, 503);
  assert.equal(sent.length, 1);
});
