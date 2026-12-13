// Sets up JUDGE MODE on devnet: the mirror tokens and demo pools a judge can try the
// guard on, the demo quote token, and the faucet's balance.
//
//   tsx scripts/judge-setup.ts --payer ~/.config/solana/id.json [--fund-faucet 1] [--dry-run]
//
// Each scenario pairs a real mainnet token with a devnet mirror of it:
//   - a mint with the real token's decimals,
//   - a demo pool (programs/demo-swap) holding the mirror token and the demo quote token.
// The report and the attestation use the real token's CoinGecko data; the buy runs on
// devnet against the mirror, through the same guard program.
//
// The payer pays rent and fees. The operator key (.keys/devnet-faucet.json, never in git)
// is the mint authority of the demo tokens, the creator of the demo pools and the faucet;
// it signs but pays nothing here. Mint keys are kept in .keys/judge-mode/ so a stopped run
// can be continued. Public addresses are written to backend/judge-mode.devnet.json.
//
// The backend must be running (default http://localhost:8787): the real tokens' figures
// are read from its report. It refuses any cluster other than devnet.

import {
  AuthorityType,
  MINT_SIZE,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createInitializeMint2Instruction,
  createMintToInstruction,
  createSetAuthorityInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, TransactionInstruction } from '@solana/web3.js';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname } from 'path';

const DEVNET_GENESIS = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const GUARD = new PublicKey('A4LaXFyrQQ8pLhQN4WtfqD3A93izk8wxar34fC2x2TCQ');
const DEMO_SWAP = new PublicKey('4LjMBPSSdkjbfYdSXrasM2uUPzdqxQnvQLnMwjRgp3gs');
const OPERATOR_KEY = '.keys/devnet-faucet.json';
const KEY_DIR = '.keys/judge-mode';
const REGISTRY = 'backend/judge-mode.devnet.json';
const QUOTE = { symbol: 'dSOL', name: 'Demo SOL', decimals: 9 };
// A judge needs about 0.002 SOL: on 13 Dec a fresh wallet created its rules account, ran all
// four scenarios and a guarded exit, and had spent 0.0019 SOL (`npm run judge:check`).
const FAUCET_GIFT = { sol: 0.015, quote: 10 };
/** Ask before spending more than this on rent and fees (the faucet's balance is separate). */
const SETUP_BUDGET_SOL = 0.3;

// The default rules a new wallet gets in the app (app/src/features/guard/data-access/rules.ts).
const DEFAULTS = { minLiquiditySol: 50, minPoolAgeDays: 3, maxTop10Pct: 50 };

type Definition = {
  id: string;
  title: string;
  summary: string;
  realMint: string;
  expect: 'pass' | 'reject';
  expectedError: string | null;
  /** Leave the mirror's mint authority live, as the real token's is. */
  keepMintAuthority?: boolean;
  priceSkewBps?: number;
};

const SCENARIOS: Definition[] = [
  {
    id: 'healthy',
    title: 'Healthy token',
    summary: 'Passes every rule, so the buy goes through.',
    realMint: '5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2',
    expect: 'pass',
    expectedError: null,
  },
  {
    id: 'mint-authority',
    title: 'Mint authority is live',
    summary: 'More of this token can be created at any time. The guard reads the mint on-chain and stops the buy.',
    realMint: 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn',
    expect: 'reject',
    expectedError: 'MintAuthorityActive',
    keepMintAuthority: true,
  },
  {
    id: 'top-holders',
    title: 'Ten wallets hold most of it',
    summary: 'CoinGecko reports what the ten largest holders own. It is above the limit, so the guard stops the buy.',
    realMint: 'GJAFwWjJ3vnTsrQVabjBVK2TYB1YtRCQXRDfDgUnpump',
    expect: 'reject',
    expectedError: 'HolderConcentrationTooHigh',
  },
  {
    id: 'price-gap',
    title: 'Pool fills 30% worse than the market',
    summary: 'The token is fine, but this demo pool gives 30% less than CoinGecko\'s price. The guard measures what arrived and reverts.',
    realMint: 'Ai66LHZG9MCzg1WKdawwqduVAXpNDUuV8M3uyq5ppump',
    expect: 'reject',
    expectedError: 'PriceGapTooWide',
    priceSkewBps: 3000,
  },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const expand = (p: string) => (p.startsWith('~') ? homedir() + p.slice(1) : p);
const sol = (lamports: number | bigint) => (Number(lamports) / LAMPORTS_PER_SOL).toFixed(6);
const flag = (name: string) => process.argv.includes(`--${name}`);

function arg(name: string, fallback?: string): string {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  if (fallback !== undefined) return fallback;
  throw new Error(`missing --${name}`);
}

function loadKeypair(path: string): Keypair {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(expand(path), 'utf8'))));
}

function loadOrCreateKeypair(path: string): Keypair {
  if (existsSync(path)) return loadKeypair(path);
  const kp = Keypair.generate();
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
  return kp;
}

const dryRun = flag('dry-run');
const backend = arg('backend', 'http://localhost:8787').replace(/\/$/, '');
const faucetTarget = Math.round(Number(arg('fund-faucet', '0')) * LAMPORTS_PER_SOL);
const connection = new Connection(process.env.DEVNET_RPC ?? 'https://api.devnet.solana.com', 'confirmed');
const payer = loadKeypair(arg('payer'));
const operator = loadOrCreateKeypair(OPERATOR_KEY);
const quoteMintKey = loadOrCreateKeypair(`${KEY_DIR}/quote-mint.json`);
const quoteMint = quoteMintKey.publicKey;

async function send(instructions: TransactionInstruction[], signers: Keypair[]): Promise<string> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  const tx = new Transaction({ feePayer: signers[0].publicKey, blockhash, lastValidBlockHeight }).add(...instructions);
  tx.sign(...signers);
  const signature = await connection.sendRawTransaction(tx.serialize(), { maxRetries: 8 });
  for (;;) {
    const status = (await connection.getSignatureStatuses([signature])).value[0];
    if (status?.err) throw new Error(`transaction ${signature} failed: ${JSON.stringify(status.err)}`);
    if (status && (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized')) return signature;
    if ((await connection.getBlockHeight('confirmed')) > lastValidBlockHeight) throw new Error(`transaction ${signature} expired`);
    await sleep(1200);
  }
}

type Real = { symbol: string; name: string; decimals: number; priceSol: number; liquiditySol: number; facts: any };

async function readReal(mint: string): Promise<Real> {
  const response = await fetch(`${backend}/api/report?mint=${mint}`);
  const body: any = await response.json();
  if (!response.ok) throw new Error(`the backend has no report for ${mint}: ${body.error}`);
  const { facts } = body;
  if (!(facts.priceSol > 0) || !(facts.liquiditySol > 0) || !Number.isInteger(body.decimals)) {
    throw new Error(`${body.symbol}: the report has no price, liquidity or decimals`);
  }
  return { symbol: body.symbol, name: body.name, decimals: body.decimals, priceSol: facts.priceSol, liquiditySol: facts.liquiditySol, facts };
}

/** What the guard program would do with the real token's figures and the default rules. */
function predicted(def: Definition, real: Real): string | null {
  const f = real.facts;
  const ageDays = f.poolCreatedAt ? (Date.now() / 1000 - f.poolCreatedAt) / 86_400 : 0;
  // The order the program checks in.
  if (f.top10Pct === null || f.top10Pct === undefined || f.top10Pct > DEFAULTS.maxTop10Pct) return 'HolderConcentrationTooHigh';
  if (ageDays < DEFAULTS.minPoolAgeDays) return 'PoolTooYoung';
  if (def.keepMintAuthority) return 'MintAuthorityActive';
  if ((def.priceSkewBps ?? 0) > 500) return 'PriceGapTooWide';
  return null;
}

async function main() {
  const genesis = await connection.getGenesisHash();
  if (genesis !== DEVNET_GENESIS) throw new Error('this script only runs against devnet');

  console.log(`payer     ${payer.publicKey.toBase58()}`);
  console.log(`operator  ${operator.publicKey.toBase58()}  (demo mint authority, pool creator, faucet)`);
  console.log(`quote     ${quoteMint.toBase58()}  (${QUOTE.symbol})\n`);

  // -- Read the real tokens and check that each scenario still shows what it is meant to. --
  const reals: Real[] = [];
  for (const def of SCENARIOS) {
    const real = await readReal(def.realMint);
    reals.push(real);
    const outcome = predicted(def, real);
    const fits = outcome === def.expectedError && (!def.keepMintAuthority || real.facts.mintAuthorityActive === true);
    console.log(
      `${def.id.padEnd(15)} ${real.symbol.padEnd(9)} top-10 ${String(real.facts.top10Pct).padStart(7)}%  ` +
        `pool ${Math.round(real.liquiditySol)} SOL  price ${real.priceSol.toPrecision(4)} SOL  → ${outcome ?? 'passes'}${fits ? '' : '   << NOT what the scenario expects'}`,
    );
    if (!fits) throw new Error(`scenario ${def.id}: the real token no longer fits; pick another token`);
    if (!def.keepMintAuthority && (real.facts.mintAuthorityActive || real.facts.freezeAuthorityActive || real.facts.blockedExtensions.length)) {
      throw new Error(`scenario ${def.id}: the real token has a live authority or a blocked extension`);
    }
  }

  // -- What exists already, and what it will cost. --
  const mintKeys = SCENARIOS.map((def) => loadOrCreateKeypair(`${KEY_DIR}/${def.id}-mint.json`));
  const existing = await connection.getMultipleAccountsInfo([quoteMint, ...mintKeys.map((k) => k.publicKey), operator.publicKey]);
  const quoteExists = !!existing[0];
  const mirrorExists = mintKeys.map((_, i) => !!existing[i + 1]);
  const operatorLamports = existing[existing.length - 1]?.lamports ?? 0;
  const mintRent = await connection.getMinimumBalanceForRentExemption(MINT_SIZE);
  const accountRent = await connection.getMinimumBalanceForRentExemption(165);
  const toCreate = mirrorExists.filter((e) => !e).length;
  const setupCost = (quoteExists ? 0 : mintRent + 10_000) + toCreate * (mintRent + 2 * accountRent + 15_000);
  const faucetFill = Math.max(0, faucetTarget - operatorLamports);
  const before = await connection.getBalance(payer.publicKey);

  console.log(`\npayer balance            ${sol(before)} SOL`);
  console.log(`setup (rent and fees)    ${sol(setupCost)} SOL  (${quoteExists ? 'quote token exists' : 'quote token'}, ${toCreate} of ${SCENARIOS.length} mirrors to create)`);
  console.log(`faucet fill              ${sol(faucetFill)} SOL  (faucet has ${sol(operatorLamports)}, target ${sol(faucetTarget)})`);
  console.log(`payer balance after      about ${sol(before - setupCost - faucetFill - (faucetFill ? 5_000 : 0))} SOL`);
  if (setupCost > SETUP_BUDGET_SOL * LAMPORTS_PER_SOL) throw new Error(`setup would cost more than ${SETUP_BUDGET_SOL} SOL: stop and ask`);
  if (before < setupCost + faucetFill + 10_000) throw new Error('the payer cannot afford this');
  if (dryRun) {
    console.log('\ndry run: nothing was sent');
    return;
  }

  // -- The demo quote token. --
  if (!quoteExists) {
    const signature = await send(
      [
        SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: quoteMint, lamports: mintRent, space: MINT_SIZE, programId: TOKEN_PROGRAM_ID }),
        createInitializeMint2Instruction(quoteMint, QUOTE.decimals, operator.publicKey, null),
      ],
      [payer, quoteMintKey],
    );
    console.log(`\nquote token created      ${signature}`);
  }

  // -- One mirror token and demo pool per scenario. --
  const entries = [];
  for (const [i, def] of SCENARIOS.entries()) {
    const real = reals[i];
    const mint = mintKeys[i].publicKey;
    const pool = PublicKey.findProgramAddressSync([Buffer.from('pool'), operator.publicKey.toBuffer(), mint.toBuffer()], DEMO_SWAP)[0];
    const poolBase = getAssociatedTokenAddressSync(mint, pool, true);
    const poolQuote = getAssociatedTokenAddressSync(quoteMint, pool, true);

    if (!mirrorExists[i]) {
      // The pool holds as much demo SOL as the real pool holds SOL, and ten times that in tokens.
      const poolSol = Math.max(200, Math.round(real.liquiditySol));
      const quoteUnits = BigInt(poolSol) * 10n ** BigInt(QUOTE.decimals);
      const baseFloat = ((poolSol * 10) / real.priceSol) * 10 ** real.decimals;
      const baseUnits = baseFloat > 9e18 ? 9_000_000_000_000_000_000n : BigInt(Math.floor(baseFloat));
      const instructions = [
        SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: mint, lamports: mintRent, space: MINT_SIZE, programId: TOKEN_PROGRAM_ID }),
        createInitializeMint2Instruction(mint, real.decimals, operator.publicKey, null),
        createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, poolBase, pool, mint),
        createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, poolQuote, pool, quoteMint),
        createMintToInstruction(mint, poolBase, operator.publicKey, baseUnits),
        createMintToInstruction(quoteMint, poolQuote, operator.publicKey, quoteUnits),
      ];
      if (!def.keepMintAuthority) instructions.push(createSetAuthorityInstruction(mint, operator.publicKey, AuthorityType.MintTokens, null));
      const signature = await send(instructions, [payer, mintKeys[i], operator]);
      console.log(`${def.id.padEnd(15)} mirror of ${real.symbol.padEnd(8)} ${signature}`);
    } else {
      console.log(`${def.id.padEnd(15)} mirror of ${real.symbol.padEnd(8)} exists already`);
    }

    entries.push({
      id: def.id,
      title: def.title,
      summary: def.summary,
      expect: def.expect,
      expectedError: def.expectedError,
      realMint: def.realMint,
      symbol: real.symbol,
      name: real.name,
      decimals: real.decimals,
      mirrorMint: mint.toBase58(),
      mirrorTokenProgram: TOKEN_PROGRAM_ID.toBase58(),
      pool: pool.toBase58(),
      poolBaseVault: poolBase.toBase58(),
      poolQuoteVault: poolQuote.toBase58(),
      mirrorMintAuthorityLive: !!def.keepMintAuthority,
      priceSkewBps: def.priceSkewBps ?? 0,
    });
  }

  // -- The faucet's balance. --
  if (faucetFill > 0) {
    const signature = await send([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: operator.publicKey, lamports: faucetFill })], [payer]);
    console.log(`faucet filled            ${signature}`);
  }

  const previous = existsSync(REGISTRY) ? JSON.parse(readFileSync(REGISTRY, 'utf8')) : {};
  const registry = {
    cluster: 'devnet',
    createdAt: previous.createdAt ?? new Date().toISOString(),
    guardProgram: GUARD.toBase58(),
    demoSwapProgram: DEMO_SWAP.toBase58(),
    operator: operator.publicKey.toBase58(),
    quote: { mint: quoteMint.toBase58(), ...QUOTE },
    faucet: FAUCET_GIFT,
    scenarios: entries,
  };
  writeFileSync(REGISTRY, JSON.stringify(registry, null, 2) + '\n');

  const after = await connection.getBalance(payer.publicKey);
  console.log(`\nregistry written to ${REGISTRY}`);
  console.log(`payer balance            ${sol(after)} SOL  (spent ${sol(before - after)}: faucet ${sol(faucetFill)}, setup ${sol(before - after - faucetFill)})`);
  console.log(`faucet balance           ${sol(await connection.getBalance(operator.publicKey))} SOL`);
}

main().catch((e) => {
  console.error(`\nFAILED: ${e.message}`);
  process.exit(1);
});
