// End-to-end smoke test of the two deployed programs on DEVNET.
//
//   tsx scripts/devnet-smoke.ts --funder ~/.config/solana/id.json
//
// What it does, with real transactions:
//   1. creates a rules account for a test user
//   2. PASS    Ed25519 verify · guard_begin · demo swap · guard_end, with a valid attestation
//   3. REJECT  the same transaction with an attestation signed by a key the user never trusted
//   4. PASS    guarded exit: Ed25519 verify · exit_begin · demo swap · exit_end
//   5. REJECT  the pool creator withdraws liquidity; the next guarded buy fails
//
// The rejected transactions are sent without the RPC's pre-check, so they land on chain
// and can be opened in an explorer.
//
// The test accounts (user, pool creator, attestor) are throwaway devnet keys kept in
// .keys/devnet-smoke/. The funder tops them up with what the run needs and gets back
// what is left at the end. It refuses any cluster other than devnet.

import * as anchor from '@coral-xyz/anchor';
import { BN, Program } from '@coral-xyz/anchor';
import {
  AuthorityType,
  MINT_SIZE,
  NATIVE_MINT,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createCloseAccountInstruction,
  createInitializeMint2Instruction,
  createMintToInstruction,
  createSetAuthorityInstruction,
  createSyncNativeInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import {
  Connection,
  Ed25519Program,
  Keypair,
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from '@solana/web3.js';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname } from 'path';

import { encodeAttestation } from '../lib/attestation';
import type { Guard } from '../target/types/guard';

const DEVNET_GENESIS = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const DEMO_SWAP = new PublicKey('4LjMBPSSdkjbfYdSXrasM2uUPzdqxQnvQLnMwjRgp3gs');
const KEY_DIR = '.keys/devnet-smoke';
const BUY = 0;
const SELL = 1;

// Small amounts: devnet SOL is scarce.
const POOL_LIQUIDITY = 50_000_000n; // 0.05 SOL in the pool's quote vault
const MIN_LIQUIDITY = 30_000_000n; // the user's rule: at least 0.03 SOL
const RUG_WITHDRAW = 40_000_000n; // the creator pulls 0.04 SOL
const SPEND = 2_000_000n; // each buy spends 0.002 SOL
const DECIMALS = 6;
// 1,000,000 lamports buy 1,000,000,000 token units (0.001 SOL for 1,000 tokens).
const PRICE = { num: 1_000_000n, den: 1_000_000_000n };
const FAIR_TOKENS = (SPEND * PRICE.den) / PRICE.num;
const CREATOR_NEEDS = 62_000_000;
const USER_NEEDS = 14_000_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const expand = (p: string) => (p.startsWith('~') ? homedir() + p.slice(1) : p);
const sol = (lamports: number | bigint) => (Number(lamports) / 1e9).toFixed(6);
const explorer = (signature: string) => `https://explorer.solana.com/tx/${signature}?cluster=devnet`;

function arg(name: string): string {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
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

const connection = new Connection(process.env.DEVNET_RPC ?? 'https://api.devnet.solana.com', 'confirmed');
const funder = loadKeypair(arg('funder'));
const user = loadOrCreateKeypair(`${KEY_DIR}/user.json`);
const creator = loadOrCreateKeypair(`${KEY_DIR}/creator.json`);
const attestor = loadOrCreateKeypair(`${KEY_DIR}/attestor.json`);
const forger = Keypair.generate(); // a key the user's rules do not name
const mintKeypair = Keypair.generate(); // a fresh demo token on every run

const idl = JSON.parse(readFileSync('target/idl/guard.json', 'utf8'));
const program = new Program<Guard>(idl, new anchor.AnchorProvider(connection, new anchor.Wallet(user), { commitment: 'confirmed' }));
const mint = mintKeypair.publicKey;
const rules = PublicKey.findProgramAddressSync([Buffer.from('rules'), user.publicKey.toBuffer()], program.programId)[0];
const pool = PublicKey.findProgramAddressSync([Buffer.from('pool'), creator.publicKey.toBuffer(), mint.toBuffer()], DEMO_SWAP)[0];
const poolBase = getAssociatedTokenAddressSync(mint, pool, true);
const poolQuote = getAssociatedTokenAddressSync(NATIVE_MINT, pool, true);
const userBase = getAssociatedTokenAddressSync(mint, user.publicKey);
const userQuote = getAssociatedTokenAddressSync(NATIVE_MINT, user.publicKey);
const creatorQuote = getAssociatedTokenAddressSync(NATIVE_MINT, creator.publicKey);

type Sent = { signature: string; err: unknown; logs: string[]; computeUnits?: number };

/** Sends a transaction and waits for it, whether it succeeds or fails on chain. */
async function send(instructions: TransactionInstruction[], signers: Keypair[], landEvenIfItFails = false): Promise<Sent> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  const tx = new Transaction({ feePayer: signers[0].publicKey, blockhash, lastValidBlockHeight }).add(...instructions);
  tx.sign(...signers);
  const signature = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: landEvenIfItFails, maxRetries: 8 });
  for (;;) {
    const status = (await connection.getSignatureStatuses([signature])).value[0];
    if (status && (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized')) break;
    if ((await connection.getBlockHeight('confirmed')) > lastValidBlockHeight) throw new Error(`transaction ${signature} expired`);
    await sleep(1200);
  }
  for (let attempt = 0; attempt < 20; attempt++) {
    const result = await connection.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
    if (result?.meta) {
      return { signature, err: result.meta.err, logs: result.meta.logMessages ?? [], computeUnits: result.meta.computeUnitsConsumed };
    }
    await sleep(1000);
  }
  throw new Error(`transaction ${signature} was confirmed but could not be read back`);
}

async function sendOk(instructions: TransactionInstruction[], signers: Keypair[]): Promise<Sent> {
  const sent = await send(instructions, signers);
  if (sent.err) throw new Error(`transaction ${sent.signature} failed: ${JSON.stringify(sent.err)}\n${sent.logs.join('\n')}`);
  return sent;
}

function demoSwapIx(direction: number, amountIn: bigint): TransactionInstruction {
  const data = Buffer.alloc(26);
  data.writeUInt8(0, 0); // swap
  data.writeUInt8(direction, 1);
  data.writeBigUInt64LE(amountIn, 2);
  data.writeBigUInt64LE(PRICE.num, 10);
  data.writeBigUInt64LE(PRICE.den, 18);
  const w = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: true });
  const r = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: false });
  return new TransactionInstruction({
    programId: DEMO_SWAP,
    keys: [
      { pubkey: user.publicKey, isSigner: true, isWritable: false },
      r(creator.publicKey),
      r(pool),
      r(mint),
      r(NATIVE_MINT),
      w(poolBase),
      w(poolQuote),
      w(userBase),
      w(userQuote),
      r(TOKEN_PROGRAM_ID),
      r(TOKEN_PROGRAM_ID),
    ],
    data,
  });
}

function withdrawIx(amount: bigint): TransactionInstruction {
  const data = Buffer.alloc(9);
  data.writeUInt8(1, 0); // withdraw
  data.writeBigUInt64LE(amount, 1);
  return new TransactionInstruction({
    programId: DEMO_SWAP,
    keys: [
      { pubkey: creator.publicKey, isSigner: true, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: pool, isSigner: false, isWritable: false },
      { pubkey: NATIVE_MINT, isSigner: false, isWritable: false },
      { pubkey: poolQuote, isSigner: false, isWritable: true },
      { pubkey: creatorQuote, isSigner: false, isWritable: true },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data,
  });
}

/** The signed CoinGecko-style snapshot, as the Ed25519 instruction the guard reads. */
async function attestationIx(signer: Keypair): Promise<TransactionInstruction> {
  const slot = await connection.getSlot('confirmed');
  return Ed25519Program.createInstructionWithPrivateKey({
    privateKey: signer.secretKey,
    message: encodeAttestation({
      mint,
      expirySlot: slot + 150,
      priceNum: PRICE.num,
      priceDen: PRICE.den,
      top10Bps: 2_500,
      poolCreatedAt: Math.floor(Date.now() / 1000) - 30 * 86_400,
    }),
  });
}

/** Ed25519 verify · guard_begin · demo swap · guard_end */
async function guardedBuy(attestationSigner: Keypair): Promise<TransactionInstruction[]> {
  const begin = await program.methods
    .guardBegin()
    .accountsStrict({
      user: user.publicKey,
      rules,
      mint,
      poolBaseVault: poolBase,
      poolQuoteVault: poolQuote,
      userBaseAccount: userBase,
      userQuoteAccount: userQuote,
      instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
    })
    .instruction();
  const end = await program.methods
    .guardEnd()
    .accountsStrict({ rules, userBaseAccount: userBase, userQuoteAccount: userQuote, poolBaseVault: poolBase, poolQuoteVault: poolQuote })
    .instruction();
  return [await attestationIx(attestationSigner), begin, demoSwapIx(BUY, SPEND), end];
}

/** Ed25519 verify · exit_begin · demo swap · exit_end */
async function guardedExit(amount: bigint): Promise<TransactionInstruction[]> {
  const begin = await program.methods
    .exitBegin()
    .accountsStrict({ user: user.publicKey, rules, userBaseAccount: userBase, userQuoteAccount: userQuote, instructions: SYSVAR_INSTRUCTIONS_PUBKEY })
    .instruction();
  const end = await program.methods.exitEnd().accountsStrict({ rules, userBaseAccount: userBase, userQuoteAccount: userQuote }).instruction();
  return [await attestationIx(attestor), begin, demoSwapIx(SELL, amount), end];
}

const tokens = async (address: PublicKey) => (await getAccount(connection, address, 'confirmed')).amount;
const report: Record<string, unknown>[] = [];
let failures = 0;

function check(name: string, ok: boolean, detail: string) {
  if (!ok) failures++;
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${name}: ${detail}`);
}

function record(step: string, expected: string, sent: Sent) {
  const guardError = sent.logs.find((l) => l.includes('Error Code:'))?.match(/Error Code: (\w+)\. Error Number: (\d+)/);
  const got = sent.err ? (guardError ? `${guardError[1]} (${guardError[2]})` : JSON.stringify(sent.err)) : 'pass';
  report.push({ step, expected, got, signature: sent.signature, computeUnits: sent.computeUnits, explorer: explorer(sent.signature) });
  console.log(`\n${step}`);
  check('result', got.startsWith(expected), `expected ${expected}, got ${got}`);
  console.log(`       ${explorer(sent.signature)}`);
  return got;
}

async function topUp(target: PublicKey, needs: number): Promise<TransactionInstruction[]> {
  const has = await connection.getBalance(target);
  return has >= needs ? [] : [SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: target, lamports: needs - has })];
}

/** Sends everything a test account holds back to the funder. */
async function sweep(from: Keypair, wrappedAccount: PublicKey, before: TransactionInstruction[] = []) {
  const instructions = [...before];
  if (await connection.getAccountInfo(wrappedAccount)) {
    instructions.push(createCloseAccountInstruction(wrappedAccount, from.publicKey, from.publicKey));
  }
  if (instructions.length) await sendOk(instructions, [from]);
  const balance = await connection.getBalance(from.publicKey);
  if (balance > 5_000) {
    await sendOk([SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: funder.publicKey, lamports: balance - 5_000 })], [from]);
  }
}

async function main() {
  if ((await connection.getGenesisHash()) !== DEVNET_GENESIS) throw new Error('this script only runs on devnet');
  for (const id of [program.programId, DEMO_SWAP]) {
    const account = await connection.getAccountInfo(id);
    if (!account?.executable) throw new Error(`program ${id.toBase58()} is not deployed on devnet`);
  }
  const funderStart = await connection.getBalance(funder.publicKey);
  console.log(`guard      ${program.programId.toBase58()}`);
  console.log(`demo swap  ${DEMO_SWAP.toBase58()}`);
  console.log(`user       ${user.publicKey.toBase58()}`);
  console.log(`attestor   ${attestor.publicKey.toBase58()}`);
  console.log(`demo token ${mint.toBase58()}`);
  console.log(`funder     ${funder.publicKey.toBase58()} (${sol(funderStart)} SOL)`);

  try {
    // Funding for the two test accounts.
    const funding = [...(await topUp(creator.publicKey, CREATOR_NEEDS)), ...(await topUp(user.publicKey, USER_NEEDS))];
    if (funding.length) await sendOk(funding, [funder]);

    // The demo token (no mint or freeze authority once set up) and its pool.
    const ata = (payer: PublicKey, account: PublicKey, owner: PublicKey, tokenMint: PublicKey) =>
      createAssociatedTokenAccountIdempotentInstruction(payer, account, owner, tokenMint);
    await sendOk(
      [
        SystemProgram.createAccount({
          fromPubkey: creator.publicKey,
          newAccountPubkey: mint,
          lamports: await connection.getMinimumBalanceForRentExemption(MINT_SIZE),
          space: MINT_SIZE,
          programId: TOKEN_PROGRAM_ID,
        }),
        createInitializeMint2Instruction(mint, DECIMALS, creator.publicKey, null),
        ata(creator.publicKey, poolBase, pool, mint),
        ata(creator.publicKey, poolQuote, pool, NATIVE_MINT),
        ata(creator.publicKey, creatorQuote, creator.publicKey, NATIVE_MINT),
        SystemProgram.transfer({ fromPubkey: creator.publicKey, toPubkey: poolQuote, lamports: POOL_LIQUIDITY }),
        createSyncNativeInstruction(poolQuote),
        createMintToInstruction(mint, poolBase, creator.publicKey, 1_000_000_000_000_000n),
        createSetAuthorityInstruction(mint, creator.publicKey, AuthorityType.MintTokens, null),
      ],
      [creator, mintKeypair],
    );

    // 1. The user's token accounts, wrapped SOL to spend, and the rules account.
    const params = {
      attestor: attestor.publicKey,
      quoteMint: NATIVE_MINT,
      minLiquidity: new BN(MIN_LIQUIDITY.toString()),
      minPoolAgeSecs: 86_400,
      maxTop10Bps: 5_000,
      maxPriceDeviationBps: 500,
      maxExitSlippageBps: 1_500,
    };
    const rulesExist = !!(await connection.getAccountInfo(rules));
    const rulesIx = rulesExist
      ? await program.methods.updateRules(params).accountsStrict({ user: user.publicKey, rules }).instruction()
      : await program.methods.initRules(params).accountsStrict({ user: user.publicKey, rules, systemProgram: SystemProgram.programId }).instruction();
    const setup = await sendOk(
      [
        ata(user.publicKey, userBase, user.publicKey, mint),
        ata(user.publicKey, userQuote, user.publicKey, NATIVE_MINT),
        SystemProgram.transfer({ fromPubkey: user.publicKey, toPubkey: userQuote, lamports: SPEND * 3n }),
        createSyncNativeInstruction(userQuote),
        rulesIx,
      ],
      [user],
    );
    const rulesAccount = await program.account.rules.fetch(rules);
    console.log(`\n1. rules account ${rulesExist ? 'updated' : 'created'}: ${rules.toBase58()}`);
    check('attestor stored', rulesAccount.attestor.equals(attestor.publicKey), rulesAccount.attestor.toBase58());
    console.log(`       ${explorer(setup.signature)}`);
    report.push({ step: '1. rules account', expected: 'pass', got: 'pass', signature: setup.signature, explorer: explorer(setup.signature) });

    // 2. A guarded buy with a valid attestation.
    const quoteBefore = await tokens(userQuote);
    const buy = await send(await guardedBuy(attestor), [user]);
    record('2. guarded buy, valid attestation (guard_begin · demo swap · guard_end)', 'pass', buy);
    check('tokens received', (await tokens(userBase)) === FAIR_TOKENS, `${await tokens(userBase)} units`);
    check('SOL spent', quoteBefore - (await tokens(userQuote)) === SPEND, `${sol(quoteBefore - (await tokens(userQuote)))} SOL`);
    check('demo leg labelled in the log', buy.logs.some((l) => l.includes('DEMO SWAP')), 'DEMO SWAP');

    // 3. The same buy with an attestation signed by a key the rules do not name.
    const baseBefore = await tokens(userBase);
    const quoteBeforeForged = await tokens(userQuote);
    const forged = await send(await guardedBuy(forger), [user], true);
    record('3. guarded buy, forged attestation signature', 'BadAttestationSigner', forged);
    check('no funds moved', (await tokens(userBase)) === baseBefore && (await tokens(userQuote)) === quoteBeforeForged, 'balances unchanged');

    // 4. A guarded exit.
    const exit = await send(await guardedExit(FAIR_TOKENS / 2n), [user]);
    record('4. guarded exit, valid attestation (exit_begin · demo swap · exit_end)', 'pass', exit);
    check('SOL received', (await tokens(userQuote)) - quoteBeforeForged === SPEND / 2n, `${sol((await tokens(userQuote)) - quoteBeforeForged)} SOL`);

    // 5. The creator pulls liquidity; the next guarded buy is rejected.
    await sendOk([withdrawIx(RUG_WITHDRAW)], [creator]);
    const rugged = await send(await guardedBuy(attestor), [user], true);
    record('5. guarded buy after the pool creator withdrew liquidity', 'LiquidityTooLow', rugged);
  } finally {
    // Give the funder back what the test accounts still hold.
    try {
      const left = (await connection.getAccountInfo(poolQuote)) ? await tokens(poolQuote) : 0n;
      await sweep(creator, creatorQuote, left > 0n ? [withdrawIx(left)] : []);
      await sweep(user, userQuote);
    } catch (e: any) {
      console.log(`\ncleanup did not finish: ${e.message}. The keys are still in ${KEY_DIR}.`);
    }
    const funderEnd = await connection.getBalance(funder.publicKey);
    console.log(`\nfunder     ${sol(funderEnd)} SOL (this run cost ${sol(funderStart - funderEnd)} SOL)`);
    mkdirSync('target', { recursive: true });
    writeFileSync(
      'target/devnet-smoke.json',
      JSON.stringify({ guard: program.programId.toBase58(), demoSwap: DEMO_SWAP.toBase58(), mint: mint.toBase58(), rules: rules.toBase58(), cost: sol(funderStart - funderEnd), steps: report }, null, 2),
    );
  }

  console.log(failures === 0 ? '\nSMOKE TEST PASSED' : `\nSMOKE TEST FAILED: ${failures} check(s)`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(`smoke test stopped: ${e.message ?? e}`);
  process.exit(1);
});
