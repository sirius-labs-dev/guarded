// Guarded buys and exits with REAL Jupiter swaps, against real mainnet pool state,
// inside a local in-process Solana VM (LiteSVM). Run with `npm run fork:test`.
//
// Nothing is sent to mainnet. Mainnet is only read: the pool accounts, the programs and
// the address lookup tables a Jupiter route needs are copied into the local VM, the
// guard program is loaded next to them, and the transactions run there. The attested
// price is the real CoinGecko price of the pool, so this also measures how far real
// execution is from the CoinGecko price.
//
//   MINTS=<mint,mint,...>   tokens to try (default: CoinGecko trending Solana pools)
//   MAX_TOKENS=<n>          how many DEXes to cover when picking tokens (default 4)
//   MAINNET_RPC=<url>       RPC to read from (default: the public mainnet endpoint)
//   COINGECKO_KEY_FILE      file holding the CoinGecko key (default: ~/coingecko-key.txt)
//   ATTEST_URL              take the attestations from a running backend (for example
//                           http://localhost:8787) instead of signing them here. The rules
//                           then trust the backend's attestor key.

import * as anchor from '@coral-xyz/anchor';
import { BN, Program } from '@coral-xyz/anchor';
import { address, getTransactionDecoder, lamports } from '@solana/kit';
import {
  AddressLookupTableAccount,
  ComputeBudgetProgram,
  Connection,
  Ed25519Program,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { Clock, FailedTransactionMetadata, LiteSVM } from 'litesvm';
import { homedir } from 'os';
import { join } from 'path';

import { encodeAttestation, priceFraction } from '../lib/attestation';
import type { Guard } from '../target/types/guard';

const MAINNET_RPC = process.env.MAINNET_RPC || 'https://api.mainnet-beta.solana.com';
const JUPITER = 'https://lite-api.jup.ag/swap/v1';
const COINGECKO = 'https://pro-api.coingecko.com/api/v3';
const KEY_FILE = process.env.COINGECKO_KEY_FILE || join(homedir(), 'coingecko-key.txt');

const WSOL = new PublicKey('So11111111111111111111111111111111111111112');
const TOKEN_PROGRAM = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const TOKEN_2022_PROGRAM = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
const ATA_PROGRAM = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
const UPGRADEABLE_LOADER = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
/** Already present in the local VM; never copied. */
const BUILT_IN = new Set([
  SystemProgram.programId.toBase58(),
  TOKEN_PROGRAM.toBase58(),
  TOKEN_2022_PROGRAM.toBase58(),
  ATA_PROGRAM.toBase58(),
  ComputeBudgetProgram.programId.toBase58(),
  Ed25519Program.programId.toBase58(),
  SYSVAR_INSTRUCTIONS_PUBKEY.toBase58(),
  'SysvarRent111111111111111111111111111111111',
  'SysvarC1ock11111111111111111111111111111111',
]);

const SPEND_LAMPORTS = 10_000_000; // 0.01 SOL per buy
const MAX_TOKENS = Number(process.env.MAX_TOKENS || 4);
const ATTEST_URL = process.env.ATTEST_URL?.replace(/\/$/, '');
const PACKET_LIMIT = 1232;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mainnet = new Connection(MAINNET_RPC, 'confirmed');
let svm: LiteSVM;

const user = Keypair.generate();
const attestor = Keypair.generate();
const idl = JSON.parse(readFileSync('target/idl/guard.json', 'utf8'));
// Only used to build instructions from the IDL; this connection is never called.
const offline = new anchor.AnchorProvider(new Connection('http://127.0.0.1:1'), new anchor.Wallet(user), {});
const program = new Program<Guard>(idl, offline);
const [rules] = PublicKey.findProgramAddressSync([Buffer.from('rules'), user.publicKey.toBuffer()], program.programId);

// ---------------------------------------------------------------- data sources

async function getJson(url: string, init?: RequestInit): Promise<any> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(url, init);
    if (res.status === 429) {
      await sleep(1500 * (attempt + 1));
      continue;
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${res.status} ${url.split('?')[0]}: ${JSON.stringify(body).slice(0, 160)}`);
    return body;
  }
  throw new Error(`rate limited: ${url.split('?')[0]}`);
}

const coingeckoKey = existsSync(KEY_FILE) ? readFileSync(KEY_FILE, 'utf8').trim() : '';
function coingecko(path: string) {
  if (!coingeckoKey) throw new Error(`CoinGecko key file not found: ${KEY_FILE}`);
  return getJson(`${COINGECKO}${path}`, { headers: { 'x-cg-pro-api-key': coingeckoKey } });
}

const toIx = (ix: any) =>
  new TransactionInstruction({
    programId: new PublicKey(ix.programId),
    keys: ix.accounts.map((a: any) => ({ pubkey: new PublicKey(a.pubkey), isSigner: a.isSigner, isWritable: a.isWritable })),
    data: Buffer.from(ix.data, 'base64'),
  });

type Route = {
  label: string;
  pool: string;
  inAmount: bigint;
  outAmount: bigint;
  setup: TransactionInstruction[];
  swap: TransactionInstruction;
  cleanup: TransactionInstruction[];
  /** Jupiter's own address lookup tables for this route. */
  tables: string[];
};

/** A single-pool Jupiter route. `maxAccounts=24` keeps the guarded transaction inside 1232 bytes. */
async function jupiterRoute(inputMint: string, outputMint: string, amount: bigint): Promise<Route> {
  const query = new URLSearchParams({
    inputMint,
    outputMint,
    amount: amount.toString(),
    slippageBps: '500',
    onlyDirectRoutes: 'true',
    maxAccounts: '24',
  });
  const quote = await getJson(`${JUPITER}/quote?${query}`);
  await sleep(1100);
  const built = await getJson(`${JUPITER}/swap-instructions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      quoteResponse: quote,
      userPublicKey: user.publicKey.toBase58(),
      wrapAndUnwrapSol: true,
      useSharedAccounts: false,
    }),
  });
  await sleep(1100);
  if (quote.routePlan.length !== 1) throw new Error(`expected one pool, got ${quote.routePlan.length}`);
  return {
    label: quote.routePlan[0].swapInfo.label,
    pool: quote.routePlan[0].swapInfo.ammKey,
    inAmount: BigInt(quote.inAmount),
    outAmount: BigInt(quote.outAmount),
    setup: (built.setupInstructions || []).map(toIx),
    swap: toIx(built.swapInstruction),
    cleanup: built.cleanupInstruction ? [toIx(built.cleanupInstruction)] : [],
    tables: built.addressLookupTableAddresses || [],
  };
}

type TokenAccount = { address: PublicKey; mint: PublicKey; owner: PublicKey; amount: bigint };

function parseTokenAccount(address: PublicKey, info: { owner: PublicKey; data: Buffer } | null): TokenAccount | null {
  if (!info || !(info.owner.equals(TOKEN_PROGRAM) || info.owner.equals(TOKEN_2022_PROGRAM))) return null;
  const d = info.data;
  if (!(d.length === 165 || (d.length > 165 && d[165] === 2))) return null;
  return {
    address,
    mint: new PublicKey(d.subarray(0, 32)),
    owner: new PublicKey(d.subarray(32, 64)),
    amount: d.readBigUInt64LE(64),
  };
}

type MintInfo = { programId: PublicKey; decimals: number; mintAuthority: boolean; freezeAuthority: boolean; extensions: number[] };

function parseMint(info: { owner: PublicKey; data: Buffer }): MintInfo {
  const d = info.data;
  const extensions: number[] = [];
  for (let at = 166; d.length > 166 && at + 4 <= d.length; ) {
    const kind = d.readUInt16LE(at);
    if (kind === 0) break;
    extensions.push(kind);
    at += 4 + d.readUInt16LE(at + 2);
  }
  return {
    programId: info.owner,
    decimals: d[44],
    mintAuthority: d.readUInt32LE(0) !== 0,
    freezeAuthority: d.readUInt32LE(46) !== 0,
    extensions,
  };
}

async function fetchAccounts(keys: PublicKey[]) {
  const out = new Map<string, Awaited<ReturnType<Connection['getAccountInfo']>>>();
  for (let i = 0; i < keys.length; i += 100) {
    const chunk = keys.slice(i, i + 100);
    const infos = await mainnet.getMultipleAccountsInfo(chunk);
    chunk.forEach((k, j) => out.set(k.toBase58(), infos[j]));
  }
  return out;
}

/** Fallback when CoinGecko does not index the route's pool: the token's own USD price over SOL's. */
async function coingeckoTokenPrice(mint: string) {
  const [token, sol] = await Promise.all([
    coingecko(`/onchain/networks/solana/tokens/${mint}`),
    coingecko(`/onchain/networks/solana/tokens/${WSOL.toBase58()}`),
  ]);
  const price = Number(token.data.attributes.price_usd) / Number(sol.data.attributes.price_usd);
  if (!(price > 0)) throw new Error('CoinGecko returned no price for this token');
  return { priceSol: price, createdAt: 0, reserveUsd: 0, name: `${token.data.attributes.symbol} / SOL`, raw: JSON.stringify(token.data) };
}

/** The pool's price in SOL per whole token, as CoinGecko reports it right now. */
async function coingeckoPool(pool: string, mint: string) {
  const found = await coingecko(`/onchain/networks/solana/pools/${pool}`).catch(() => null);
  if (!found) return coingeckoTokenPrice(mint);
  const { data } = found;
  const a = data.attributes;
  const base = data.relationships.base_token.data.id.replace(/^solana_/, '');
  const quote = data.relationships.quote_token.data.id.replace(/^solana_/, '');
  let price: number;
  if (base === mint && quote === WSOL.toBase58()) price = Number(a.base_token_price_quote_token);
  else if (quote === mint && base === WSOL.toBase58()) price = Number(a.quote_token_price_base_token);
  else throw new Error(`pool ${pool} is not a SOL pair for this token`);
  if (!(price > 0)) throw new Error('CoinGecko returned no price for this pool');
  return {
    priceSol: price,
    createdAt: Math.floor(new Date(a.pool_created_at).getTime() / 1000),
    reserveUsd: Number(a.reserve_in_usd),
    name: a.name as string,
    raw: JSON.stringify(data),
  };
}

async function coingeckoTop10Bps(mint: string): Promise<number> {
  try {
    const { data } = await coingecko(`/onchain/networks/solana/tokens/${mint}/info`);
    const top10 = Number(data.attributes.holders?.distribution_percentage?.top_10);
    return Number.isFinite(top10) ? Math.min(10_000, Math.round(top10 * 100)) : 0;
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------- one token, prepared

type Case = {
  mint: PublicKey;
  mintInfo: MintInfo;
  buy: Route;
  sell: Route | null;
  baseVault: TokenAccount;
  quoteVault: TokenAccount;
  cg: Awaited<ReturnType<typeof coingeckoPool>>;
  top10Bps: number;
  expected: string;
  accounts: Map<string, Awaited<ReturnType<Connection['getAccountInfo']>>>;
};

const ata = (mint: PublicKey, tokenProgram: PublicKey) =>
  PublicKey.findProgramAddressSync([user.publicKey.toBuffer(), tokenProgram.toBuffer(), mint.toBuffer()], ATA_PROGRAM)[0];

async function prepare(mintAddress: string): Promise<Case> {
  const mint = new PublicKey(mintAddress);
  const buy = await jupiterRoute(WSOL.toBase58(), mintAddress, BigInt(SPEND_LAMPORTS));
  // Selling back 90% of what the buy is quoted to return. May fail for tokens we cannot buy.
  const sell = await jupiterRoute(mintAddress, WSOL.toBase58(), (buy.outAmount * 9n) / 10n).catch(() => null);

  const keys = new Map<string, PublicKey>();
  for (const ix of [...buy.setup, buy.swap, ...buy.cleanup, ...(sell ? [...sell.setup, sell.swap, ...sell.cleanup] : [])]) {
    keys.set(ix.programId.toBase58(), ix.programId);
    ix.keys.forEach((k) => keys.set(k.pubkey.toBase58(), k.pubkey));
  }
  keys.set(mintAddress, mint);
  for (const table of [...buy.tables, ...(sell?.tables ?? [])]) keys.set(table, new PublicKey(table));
  const accounts = await fetchAccounts([...keys.values()]);

  const mintAccount = accounts.get(mintAddress);
  if (!mintAccount) throw new Error('mint not found on mainnet');
  const mintInfo = parseMint(mintAccount);

  // The pool's vaults: a token account for this mint and one for wrapped SOL, used by
  // the swap instruction and owned by the same authority. This is how the app finds them.
  const tokenAccounts = buy.swap.keys
    .map((k) => parseTokenAccount(k.pubkey, accounts.get(k.pubkey.toBase58()) ?? null))
    .filter((t): t is TokenAccount => !!t && !t.owner.equals(user.publicKey));
  const pairs = tokenAccounts
    .filter((t) => t.mint.equals(mint))
    .flatMap((base) => tokenAccounts.filter((q) => q.mint.equals(WSOL) && q.owner.equals(base.owner)).map((quote) => ({ base, quote })))
    .sort((a, b) => (b.quote.amount > a.quote.amount ? 1 : -1));
  if (!pairs.length) throw new Error(`no vault pair found in the ${buy.label} route`);

  const cg = await coingeckoPool(buy.pool, mintAddress);
  const top10Bps = await coingeckoTop10Bps(mintAddress);
  const expected = mintInfo.mintAuthority ? 'MintAuthorityActive' : mintInfo.freezeAuthority ? 'FreezeAuthorityActive' : 'pass';
  return { mint, mintInfo, buy, sell, baseVault: pairs[0].base, quoteVault: pairs[0].quote, cg, top10Bps, expected, accounts };
}

// ---------------------------------------------------------------- local VM

const kitAddress = (key: PublicKey | string) => address(typeof key === 'string' ? key : key.toBase58());

/** Copies the mainnet accounts and programs every case needs into a fresh local VM. */
async function loadState(cases: Case[]) {
  svm = new LiteSVM();
  // GUARD_SO picks the build to test, for example the SBPF v3 build that devnet deploys need.
  svm.addProgramFromFile(kitAddress(program.programId), process.env.GUARD_SO ?? 'target/deploy/guard.so');

  const seen = new Set<string>();
  let accounts = 0;
  const programs: string[] = [];
  for (const c of cases) {
    for (const [key, info] of c.accounts) {
      if (!info || BUILT_IN.has(key) || seen.has(key)) continue;
      seen.add(key);
      if (info.executable && info.owner.equals(UPGRADEABLE_LOADER)) {
        // The program account only points at its code; fetch the code itself.
        const [programData] = PublicKey.findProgramAddressSync([new PublicKey(key).toBuffer()], UPGRADEABLE_LOADER);
        const code = await mainnet.getAccountInfo(programData);
        if (!code) throw new Error(`program data missing for ${key}`);
        svm.addProgram(kitAddress(key), code.data.subarray(45));
        programs.push(key);
      } else if (info.executable) {
        svm.addProgramWithLoader(kitAddress(key), info.data, kitAddress(info.owner));
        programs.push(key);
      } else {
        svm.setAccount({
          address: kitAddress(key),
          data: info.data,
          executable: false,
          lamports: lamports(BigInt(info.lamports)),
          programAddress: kitAddress(info.owner),
          space: BigInt(info.data.length),
        });
        accounts++;
      }
    }
  }
  // Same slot and time as mainnet, so lookup tables are active and pools see a sane clock.
  const slot = BigInt(await mainnet.getSlot()) + 10n;
  const now = BigInt(Math.floor(Date.now() / 1000));
  const epoch = slot / 432_000n;
  svm.setClock(new Clock(slot, now - 86_400n, epoch, epoch + 1n, now));
  svm.airdrop(kitAddress(user.publicKey), lamports(BigInt(20 * LAMPORTS_PER_SOL)));
  console.log(`local VM loaded with ${accounts} mainnet accounts and ${programs.length} mainnet programs`);
}

function tableFor(c: Case, route: Route): AddressLookupTableAccount[] {
  return route.tables.flatMap((key) => {
    const info = c.accounts.get(key);
    return info ? [new AddressLookupTableAccount({ key: new PublicKey(key), state: AddressLookupTableAccount.deserialize(info.data) })] : [];
  });
}

// ---------------------------------------------------------------- transactions

function attestation(c: Case, f: { expirySlot: number; priceSkew?: number }): Buffer {
  const { num, den } = priceFraction(c.cg.priceSol * (f.priceSkew ?? 1), c.mintInfo.decimals);
  return encodeAttestation({
    mint: c.mint,
    expirySlot: f.expirySlot,
    priceNum: num,
    priceDen: den,
    top10Bps: c.top10Bps,
    poolCreatedAt: c.cg.createdAt,
    rawJson: c.cg.raw,
  });
}

const currentSlot = () => Number(svm.getClock().slot);

type AttestOptions = { expiresIn?: number; priceSkew?: number; /** sign here even when a backend is in use */ local?: boolean };

/** The backend's answer for a token: the signed snapshot and the figures inside it. */
async function backendAttestation(c: Case) {
  const url = `${ATTEST_URL}/api/attest?mint=${c.mint.toBase58()}&cluster=mainnet`;
  try {
    return await getJson(`${url}&pool=${c.buy.pool}`);
  } catch (e: any) {
    // The backend refuses a pool CoinGecko does not index, and the app would stop there.
    // A token that must be rejected on-chain anyway still needs a validly signed snapshot
    // to get that far, so for those the token's largest SOL pool is attested instead.
    if (c.expected === 'pass' || !String(e.message).startsWith('404')) throw e;
    console.log(`  (the backend does not attest this route's pool: ${String(e.message).slice(0, 90)}; using the token's largest SOL pool)`);
    return getJson(url);
  }
}

/** The Ed25519 instruction that carries the attestation, and the slot it expires at. */
async function attestationIx(c: Case, f: AttestOptions = {}): Promise<{ ix: TransactionInstruction; expirySlot: number }> {
  if (ATTEST_URL && !f.local) {
    const a = await backendAttestation(c);
    const ix = Ed25519Program.createInstructionWithPublicKey({
      publicKey: new PublicKey(a.attestor).toBytes(),
      message: Buffer.from(a.message, 'base64'),
      signature: Buffer.from(a.signature, 'base64'),
    });
    return { ix, expirySlot: a.fields.expirySlot };
  }
  const expirySlot = currentSlot() + (f.expiresIn ?? 150);
  const ix = Ed25519Program.createInstructionWithPrivateKey({
    privateKey: attestor.secretKey,
    message: attestation(c, { expirySlot, priceSkew: f.priceSkew }),
  });
  return { ix, expirySlot };
}

/** Runs `fn` with the VM's clock moved to `slot`, then puts the clock back. */
function atSlot<T>(slot: number, fn: () => T): T {
  const clock = svm.getClock();
  svm.setClock(new Clock(BigInt(slot), clock.epochStartTimestamp, clock.epoch, clock.leaderScheduleEpoch, clock.unixTimestamp));
  try {
    return fn();
  } finally {
    svm.setClock(clock);
  }
}

type Outcome = { ok: boolean; error: string; bytes: number; units: number; guardUnits: number[]; logs: string[] };

function send(instructions: TransactionInstruction[], tables: AddressLookupTableAccount[] = []): Outcome {
  const message = new TransactionMessage({
    payerKey: user.publicKey,
    recentBlockhash: svm.latestBlockhash(),
    instructions,
  }).compileToV0Message(tables);
  const tx = new VersionedTransaction(message);
  tx.sign([user]);
  const wire = tx.serialize();
  const result = svm.sendTransaction(getTransactionDecoder().decode(wire));
  svm.expireBlockhash();

  const failed = result instanceof FailedTransactionMetadata;
  const meta = failed ? result.meta() : result;
  const logs = meta.logs();
  const marker = `Program ${program.programId.toBase58()} consumed `;
  const named = logs.map((l) => l.match(/Error Code: (\w+)\./)?.[1]).find(Boolean);
  return {
    ok: !failed,
    error: failed ? named ?? lastFailure(logs) ?? result.toString().slice(0, 110) : '',
    bytes: wire.length,
    units: Number(meta.computeUnitsConsumed()),
    guardUnits: logs.filter((l) => l.startsWith(marker)).map((l) => Number(l.slice(marker.length).split(' ')[0])),
    logs,
  };
}

function lastFailure(logs: string[]): string | undefined {
  const line = [...logs].reverse().find((l) => / failed: /.test(l));
  return line?.replace(/^Program /, '').slice(0, 110);
}

function tokenBalance(key: PublicKey): bigint {
  const account = svm.getAccount(kitAddress(key));
  if (!account.exists) return 0n;
  return parseTokenAccount(key, { owner: new PublicKey(account.programAddress), data: Buffer.from(account.data) })?.amount ?? 0n;
}

async function guardedBuy(c: Case, f: AttestOptions & { /** send it one slot after the snapshot expired */ late?: boolean } = {}) {
  const signed = await attestationIx(c, f);
  const userBase = ata(c.mint, c.mintInfo.programId);
  const userQuote = ata(WSOL, TOKEN_PROGRAM);
  const begin = await program.methods
    .guardBegin()
    .accountsStrict({
      user: user.publicKey,
      rules,
      mint: c.mint,
      poolBaseVault: c.baseVault.address,
      poolQuoteVault: c.quoteVault.address,
      userBaseAccount: userBase,
      userQuoteAccount: userQuote,
      instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
    })
    .instruction();
  const end = await program.methods
    .guardEnd()
    .accountsStrict({
      rules,
      userBaseAccount: userBase,
      userQuoteAccount: userQuote,
      poolBaseVault: c.baseVault.address,
      poolQuoteVault: c.quoteVault.address,
    })
    .instruction();
  const instructions = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 }),
    ...c.buy.setup,
    signed.ix,
    begin,
    c.buy.swap,
    end,
    ...c.buy.cleanup,
  ];
  const before = { base: tokenBalance(userBase), quoteVault: tokenBalance(c.quoteVault.address), baseVault: tokenBalance(c.baseVault.address) };
  const outcome = f.late ? atSlot(signed.expirySlot + 1, () => send(instructions, tableFor(c, c.buy))) : send(instructions, tableFor(c, c.buy));
  return {
    ...outcome,
    received: tokenBalance(userBase) - before.base,
    vaultQuoteIn: tokenBalance(c.quoteVault.address) - before.quoteVault,
    vaultBaseOut: before.baseVault - tokenBalance(c.baseVault.address),
  };
}

async function guardedExit(c: Case) {
  if (!c.sell) throw new Error('no sell route');
  const signed = await attestationIx(c);
  const userBase = ata(c.mint, c.mintInfo.programId);
  const userQuote = ata(WSOL, TOKEN_PROGRAM);
  const begin = await program.methods
    .exitBegin()
    .accountsStrict({ user: user.publicKey, rules, userBaseAccount: userBase, userQuoteAccount: userQuote, instructions: SYSVAR_INSTRUCTIONS_PUBKEY })
    .instruction();
  const end = await program.methods.exitEnd().accountsStrict({ rules, userBaseAccount: userBase, userQuoteAccount: userQuote }).instruction();
  const instructions = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 }),
    ...c.sell.setup,
    signed.ix,
    begin,
    c.sell.swap,
    end,
    ...c.sell.cleanup,
  ];
  const before = { base: tokenBalance(userBase), lamports: svm.getBalance(kitAddress(user.publicKey)) ?? 0n };
  const outcome = send(instructions, tableFor(c, c.sell));
  return {
    ...outcome,
    sold: before.base - tokenBalance(userBase),
    lamportsBack: BigInt(svm.getBalance(kitAddress(user.publicKey)) ?? 0n) - BigInt(before.lamports),
  };
}

// ---------------------------------------------------------------- run

async function candidateMints(): Promise<string[]> {
  if (process.env.MINTS) return process.env.MINTS.split(',').map((m) => m.trim()).filter(Boolean);
  const pages = await Promise.all([1, 2].map((page) => coingecko(`/onchain/networks/solana/trending_pools?page=${page}`).catch(() => ({ data: [] }))));
  const mints: string[] = [];
  for (const pool of pages.flatMap((p) => p.data)) {
    const base = pool.relationships.base_token.data.id.replace(/^solana_/, '');
    const quote = pool.relationships.quote_token.data.id.replace(/^solana_/, '');
    if (quote === WSOL.toBase58() && !mints.includes(base)) mints.push(base);
  }
  return mints;
}

async function main() {
  const rows: Record<string, unknown>[] = [];
  const cases: Case[] = [];
  const candidates = await candidateMints();
  console.log(`preparing routes for up to ${MAX_TOKENS} tokens (plus USDC as a known live-mint-authority token)`);
  for (const mint of candidates) {
    if (cases.filter((c) => c.expected === 'pass').length >= MAX_TOKENS) break;
    try {
      const c = await prepare(mint);
      if (cases.some((x) => x.expected === 'pass' && x.buy.label === c.buy.label) && !process.env.MINTS) continue; // one per DEX
      cases.push(c);
      console.log(`  ${c.cg.name} via ${c.buy.label}: expect ${c.expected}`);
    } catch (e: any) {
      console.log(`  skipped ${mint.slice(0, 6)}…: ${e.message.slice(0, 120)}`);
    }
  }
  if (!process.env.MINTS) {
    try {
      cases.push(await prepare(USDC));
    } catch (e: any) {
      console.log(`  skipped USDC: ${e.message.slice(0, 120)}`);
    }
  }
  if (!cases.length) throw new Error('no usable tokens');

  await loadState(cases);
  // With a backend in use, the rules name the backend's attestor: nothing signed here is trusted.
  const trustedAttestor = ATTEST_URL ? new PublicKey((await getJson(`${ATTEST_URL}/api/health`)).attestors.mainnet) : attestor.publicKey;
  if (ATTEST_URL) console.log(`attestations come from ${ATTEST_URL}, signed by ${trustedAttestor.toBase58()}`);
  type Limits = { minPoolAgeSecs?: number; maxTop10Bps?: number };
  const ruleSet = (minLiquidity: bigint, limits: Limits = {}) => ({
    attestor: trustedAttestor,
    quoteMint: WSOL,
    minLiquidity: new BN(minLiquidity.toString()), // SOL in the pool's quote vault
    minPoolAgeSecs: limits.minPoolAgeSecs ?? 0,
    maxTop10Bps: limits.maxTop10Bps ?? 10_000,
    maxPriceDeviationBps: 500, // 5%
    maxExitSlippageBps: 1_500, // 15%
  });
  const ONE_SOL = BigInt(LAMPORTS_PER_SOL);
  const setMinLiquidity = async (lamportsMin: bigint, limits: Limits = {}) => {
    const ix = await program.methods.updateRules(ruleSet(lamportsMin, limits)).accountsStrict({ user: user.publicKey, rules }).instruction();
    const o = send([ix]);
    if (!o.ok) throw new Error(`update_rules failed: ${o.error}`);
  };
  const initRules = await program.methods
    .initRules(ruleSet(ONE_SOL))
    .accountsStrict({ user: user.publicKey, rules, systemProgram: SystemProgram.programId })
    .instruction();
  const created = send([initRules]);
  if (!created.ok) throw new Error(`init_rules failed: ${created.error}\n${created.logs.join('\n')}`);

  for (const c of cases) {
    const row = (step: string, expected: string, o: Outcome, extra: Record<string, unknown> = {}) => {
      // A failure inside the swap itself, before guard_end runs, says nothing about the
      // guard. It happens with market-maker pools whose quotes expire within a few slots
      // and so cannot be replayed from a copy of their accounts.
      const insideSwap = !o.ok && !/^[A-Z]\w+$/.test(o.error);
      const got = o.ok ? 'pass' : insideSwap ? 'swap not replayable offline' : o.error;
      rows.push({
        token: c.cg.name,
        dex: c.buy.label,
        step,
        expected,
        got,
        match: insideSwap ? 'n/a' : got === expected,
        bytes: o.bytes,
        units: o.units,
        guardUnits: o.guardUnits.join('+'),
        quotedVsCoinGeckoBps: quotedGapBps,
        ...extra,
      });
      console.log(`  ${got === expected ? 'OK ' : insideSwap ? '-- ' : '!! '} ${step}: expected ${expected}, got ${got} (${o.bytes} bytes${o.bytes > PACKET_LIMIT ? ' OVER THE LIMIT' : ''}, ${o.units} CU)`);
      if (insideSwap) console.log(`        ${o.error}`);
      else if (got !== expected) console.log(o.logs.slice(process.env.DEBUG ? 0 : -12).map((l) => `        ${l}`).join('\n'));
    };
    // Jupiter's quoted price against CoinGecko's price for the same pool, before anything runs.
    const quotedPrice = Number(c.buy.inAmount) / 1e9 / (Number(c.buy.outAmount) / 10 ** c.mintInfo.decimals);
    const quotedGapBps = Math.round((quotedPrice / c.cg.priceSol - 1) * 10_000);
    console.log(`\n${c.cg.name} via ${c.buy.label}  [mint ${c.mint.toBase58()}, pool ${c.buy.pool.slice(0, 6)}…, quote vault ${(Number(c.quoteVault.amount) / 1e9).toFixed(1)} SOL, Jupiter quote vs CoinGecko ${quotedGapBps} bps]`);
    if (process.env.DEBUG) {
      for (const ix of [...c.buy.setup, c.buy.swap, ...c.buy.cleanup]) console.log(`    ix ${ix.programId.toBase58().slice(0, 8)} keys=${ix.keys.length} data=${ix.data.toString('hex').slice(0, 24)} ${ix.keys.slice(0, 4).map((k) => k.pubkey.toBase58().slice(0, 6)).join(',')}`);
      console.log(`    user ${user.publicKey.toBase58().slice(0, 6)} userBase ${ata(c.mint, c.mintInfo.programId).toBase58().slice(0, 6)} userQuote ${ata(WSOL, TOKEN_PROGRAM).toBase58().slice(0, 6)} mintProgram ${c.mintInfo.programId.toBase58().slice(0, 6)} ext=${c.mintInfo.extensions}`);
    }
    try {
      if (c.expected !== 'pass') {
        await setMinLiquidity(ONE_SOL); // back to rules without limits, so the token's own flaw is what rejects it
        row('buy', c.expected, await guardedBuy(c));
        continue;
      }
      const baseLiquidity = c.quoteVault.amount < ONE_SOL ? c.quoteVault.amount : ONE_SOL;
      if (ATTEST_URL) {
        // The backend's snapshots are the only trusted ones; the rules are moved around its real figures.
        const figures = (await backendAttestation(c)).fields;
        row('buy, snapshot signed by another key', 'BadAttestationSigner', await guardedBuy(c, { local: true }));
        row('buy, backend snapshot used after it expired', 'AttestationExpired', await guardedBuy(c, { late: true }));
        const poolAge = Math.floor(Date.now() / 1000) - figures.poolCreatedAt;
        await setMinLiquidity(baseLiquidity, { minPoolAgeSecs: poolAge + 86_400 });
        row('buy, pool younger than my minimum', 'PoolTooYoung', await guardedBuy(c));
        if (figures.top10Bps > 0) {
          await setMinLiquidity(baseLiquidity, { maxTop10Bps: figures.top10Bps - 1 });
          row('buy, top-10 holders above my limit', 'HolderConcentrationTooHigh', await guardedBuy(c));
        }
        // From here on: rules the token really meets, taken from the backend's own figures.
        await setMinLiquidity(baseLiquidity, { minPoolAgeSecs: Math.max(0, poolAge - 3_600), maxTop10Bps: figures.top10Bps });
      } else {
        row('buy, expired snapshot', 'AttestationExpired', await guardedBuy(c, { expiresIn: -1 }));
        row('buy, attested price 25% off', 'PriceGapTooWide', await guardedBuy(c, { priceSkew: 0.75 }));
        await setMinLiquidity(c.quoteVault.amount + ONE_SOL); // a rule just above what the pool really holds
        row('buy, pool below my minimum', 'LiquidityTooLow', await guardedBuy(c));
        await setMinLiquidity(baseLiquidity);
      }
      const buy = await guardedBuy(c);
      const executed = buy.received > 0n ? SPEND_LAMPORTS / 1e9 / (Number(buy.received) / 10 ** c.mintInfo.decimals) : 0;
      const gapBps = executed ? Math.round((executed / c.cg.priceSol - 1) * 10_000) : null;
      row('buy', 'pass', buy, {
        executedVsCoinGeckoBps: gapBps,
        // How the pool's own vaults moved: all of the payment in, all of the tokens out?
        quoteIntoVaultPct: Math.round((Number(buy.vaultQuoteIn) / SPEND_LAMPORTS) * 10_000) / 100,
        baseFromVaultPct: buy.received > 0n ? Math.round((Number(buy.vaultBaseOut) / Number(buy.received)) * 10_000) / 100 : null,
      });
      if (c.sell && buy.ok) {
        const exit = await guardedExit(c);
        row('exit', 'pass', exit);
      }
    } catch (e: any) {
      console.log(`  !!  error: ${e.message.slice(0, 300)}`);
      rows.push({ token: c.cg.name, dex: c.buy.label, step: 'error', expected: c.expected, got: e.message.slice(0, 200), match: false });
    }
  }

  writeFileSync('target/fork-report.json', JSON.stringify(rows, null, 2));
  console.log('\n');
  console.table(
    rows.map((r: any) => ({ token: r.token, dex: r.dex, step: r.step, got: String(r.got).slice(0, 40), match: r.match, bytes: r.bytes, CU: r.units, guardCU: r.guardUnits, 'quote vs CG (bps)': r.quotedVsCoinGeckoBps, 'executed vs CG (bps)': r.executedVsCoinGeckoBps, 'quote→vault %': r.quoteIntoVaultPct, 'base←vault %': r.baseFromVaultPct })),
  );
  const bad = rows.filter((r) => r.match === false).length;
  const skipped = rows.filter((r) => r.match === 'n/a').length;
  const checked = rows.length - skipped;
  console.log(`${checked - bad} of ${checked} steps matched` + (skipped ? `; ${skipped} could not be replayed offline` : ''));
  return bad;
}

main()
  .then((bad) => process.exit(bad ? 1 : 0))
  .catch((e) => {
    console.error(e);
    process.exit(2);
  });
