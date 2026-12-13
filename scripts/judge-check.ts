// Runs every judge-mode scenario on DEVNET, the way the app does, and checks the outcome.
//
//   tsx scripts/judge-check.ts [--backend http://localhost:8787]
//
// A throwaway wallet (.keys/judge-check/user.json) plays the judge:
//   1. it asks the backend's faucet for devnet SOL and demo quote tokens;
//   2. it creates its rules account with the app's default rules;
//   3. for each scenario it takes the signed CoinGecko snapshot and the quote from the
//      backend and sends   Ed25519 verify · guard_begin · demo swap · guard_end;
//   4. it sells half of what the passing scenario bought, as a guarded exit.
// Transactions are sent without the RPC's pre-check, so rejected ones land on chain and
// can be opened in an explorer. What is left of the wallet's SOL goes back to the faucet.
// It refuses any cluster other than devnet and uses no key but the throwaway wallet's.

import * as anchor from '@coral-xyz/anchor';
import { BN, Program } from '@coral-xyz/anchor';
import { TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, getAccount, getAssociatedTokenAddressSync } from '@solana/spl-token';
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
import { dirname } from 'path';

import type { Guard } from '../target/types/guard';

const DEVNET_GENESIS = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const USER_KEY = '.keys/judge-check/user.json';
const SPEND = 100_000_000n; // 0.1 demo SOL per buy
const BUY = 0;
const SELL = 1;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const explorer = (signature: string) => `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
const backend = (() => {
  const i = process.argv.indexOf('--backend');
  return (i >= 0 ? process.argv[i + 1] : 'http://localhost:8787').replace(/\/$/, '');
})();

function loadOrCreateKeypair(path: string): Keypair {
  if (existsSync(path)) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, 'utf8'))));
  const kp = Keypair.generate();
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
  return kp;
}

async function api(path: string, init?: RequestInit): Promise<any> {
  const response = await fetch(backend + path, init);
  const body: any = await response.json();
  if (!response.ok) throw Object.assign(new Error(`${path}: ${response.status} ${body.error}`), { status: response.status });
  return body;
}

const connection = new Connection(process.env.DEVNET_RPC ?? 'https://api.devnet.solana.com', 'confirmed');
const user = loadOrCreateKeypair(USER_KEY);
const idl = JSON.parse(readFileSync('target/idl/guard.json', 'utf8'));
const program = new Program<Guard>(idl, new anchor.AnchorProvider(connection, new anchor.Wallet(user), { commitment: 'confirmed' }));
const errorNames = new Map<number, string>(idl.errors.map((e: { code: number; name: string }) => [e.code, e.name]));
const rules = PublicKey.findProgramAddressSync([Buffer.from('rules'), user.publicKey.toBuffer()], program.programId)[0];

type Sent = { signature: string; error: string | null; computeUnits?: number };

/** Sends without the pre-check and reads back what the chain did with it. */
async function send(instructions: TransactionInstruction[]): Promise<Sent> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  const tx = new Transaction({ feePayer: user.publicKey, blockhash, lastValidBlockHeight }).add(...instructions);
  tx.sign(user);
  const signature = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 8 });
  for (;;) {
    const status = (await connection.getSignatureStatuses([signature])).value[0];
    if (status && (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized')) break;
    if ((await connection.getBlockHeight('confirmed')) > lastValidBlockHeight) throw new Error(`transaction ${signature} expired`);
    await sleep(1200);
  }
  for (let attempt = 0; attempt < 20; attempt++) {
    const result = await connection.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
    if (result?.meta) {
      const err: any = result.meta.err;
      const custom = err?.InstructionError?.[1]?.Custom;
      const error = !err ? null : typeof custom === 'number' ? (errorNames.get(custom) ?? `custom error ${custom}`) : JSON.stringify(err);
      return { signature, error, computeUnits: result.meta.computeUnitsConsumed };
    }
    await sleep(1000);
  }
  throw new Error(`transaction ${signature} was confirmed but could not be read back`);
}

function demoSwap(scenario: any, registry: any, direction: number, amountIn: bigint, priceNum: bigint, priceDen: bigint, userBase: PublicKey, userQuote: PublicKey) {
  const data = Buffer.alloc(26);
  data.writeUInt8(0, 0); // swap
  data.writeUInt8(direction, 1);
  data.writeBigUInt64LE(amountIn, 2);
  data.writeBigUInt64LE(priceNum, 10);
  data.writeBigUInt64LE(priceDen, 18);
  const w = (address: string | PublicKey) => ({ pubkey: new PublicKey(address), isSigner: false, isWritable: true });
  const r = (address: string | PublicKey) => ({ pubkey: new PublicKey(address), isSigner: false, isWritable: false });
  return new TransactionInstruction({
    programId: new PublicKey(registry.demoSwapProgram),
    keys: [
      { pubkey: user.publicKey, isSigner: true, isWritable: false },
      r(registry.operator),
      r(scenario.pool),
      r(scenario.mirrorMint),
      r(registry.quote.mint),
      w(scenario.poolBaseVault),
      w(scenario.poolQuoteVault),
      w(userBase),
      w(userQuote),
      r(scenario.mirrorTokenProgram),
      r(TOKEN_PROGRAM_ID),
    ],
    data,
  });
}

const attestationIx = (signed: any) =>
  Ed25519Program.createInstructionWithPublicKey({
    publicKey: new PublicKey(signed.attestor).toBytes(),
    message: Buffer.from(signed.message, 'base64'),
    signature: Buffer.from(signed.signature, 'base64'),
  });

/** The gap the program will measure, in percent: executed price against attested price. */
function gapPct(signed: any, quote: any): number {
  const executed = BigInt(quote.priceNum) * BigInt(signed.fields.priceDen);
  const attested = BigInt(signed.fields.priceNum) * BigInt(quote.priceDen);
  return Number(((executed > attested ? executed - attested : attested - executed) * 100_000n) / attested) / 1000;
}

async function main() {
  if ((await connection.getGenesisHash()) !== DEVNET_GENESIS) throw new Error('this script only runs on devnet');
  const registry = await api('/api/scenarios');
  if (!registry.ready || !registry.attestor) throw new Error('judge mode is not set up on this backend');
  const quoteMint = new PublicKey(registry.quote.mint);
  const userQuote = getAssociatedTokenAddressSync(quoteMint, user.publicKey);
  console.log(`backend   ${backend}`);
  console.log(`wallet    ${user.publicKey.toBase58()}`);
  console.log(`attestor  ${registry.attestor}\n`);

  // 1. The faucet.
  try {
    const claim = await api('/api/faucet', { method: 'POST', body: JSON.stringify({ address: user.publicKey.toBase58() }) });
    console.log(`faucet    ${claim.kind}: ${claim.sol} SOL, ${claim.quote} ${claim.quoteSymbol}\n          ${claim.explorer}`);
  } catch (e: any) {
    if (e.status !== 409 && e.status !== 429) throw e;
    console.log(`faucet    not needed: ${e.message}`);
  }

  // 2. The rules account, with the app's defaults.
  const params = {
    attestor: new PublicKey(registry.attestor),
    quoteMint,
    minLiquidity: new BN(50).mul(new BN(10).pow(new BN(registry.quote.decimals))),
    minPoolAgeSecs: 3 * 86_400,
    maxTop10Bps: 5_000,
    maxPriceDeviationBps: 500,
    maxExitSlippageBps: 1_500,
  };
  const rulesIx = (await connection.getAccountInfo(rules))
    ? await program.methods.updateRules(params).accountsStrict({ user: user.publicKey, rules }).instruction()
    : await program.methods.initRules(params).accountsStrict({ user: user.publicKey, rules, systemProgram: SystemProgram.programId }).instruction();
  const setRules = await send([rulesIx]);
  if (setRules.error) throw new Error(`could not set the rules: ${setRules.error} ${explorer(setRules.signature)}`);
  console.log(`rules     ${rules.toBase58()}\n          ${explorer(setRules.signature)}\n`);

  // 3. Every scenario.
  const results: Record<string, unknown>[] = [];
  let failures = 0;
  let bought: { scenario: any; userBase: PublicKey; amount: bigint } | null = null;
  for (const scenario of registry.scenarios) {
    const mint = new PublicKey(scenario.mirrorMint);
    const userBase = getAssociatedTokenAddressSync(mint, user.publicKey);
    const [signed, quote] = await Promise.all([
      api(`/api/attest?cluster=devnet&scenario=${scenario.id}`),
      api(`/api/quote?scenario=${scenario.id}&amount=${SPEND}&side=buy`),
    ]);
    const begin = await program.methods
      .guardBegin()
      .accountsStrict({
        user: user.publicKey,
        rules,
        mint,
        poolBaseVault: new PublicKey(scenario.poolBaseVault),
        poolQuoteVault: new PublicKey(scenario.poolQuoteVault),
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
        poolBaseVault: new PublicKey(scenario.poolBaseVault),
        poolQuoteVault: new PublicKey(scenario.poolQuoteVault),
      })
      .instruction();
    const sent = await send([
      createAssociatedTokenAccountIdempotentInstruction(user.publicKey, userBase, user.publicKey, mint),
      attestationIx(signed),
      begin,
      demoSwap(scenario, registry, BUY, SPEND, BigInt(quote.priceNum), BigInt(quote.priceDen), userBase, userQuote),
      end,
    ]);
    const ok = sent.error === scenario.expectedError;
    if (!ok) failures++;
    const got = sent.error ?? 'pass';
    console.log(
      `${ok ? 'OK  ' : 'FAIL'} ${scenario.id.padEnd(15)} ${scenario.symbol.padEnd(8)} expected ${String(scenario.expectedError ?? 'pass').padEnd(27)} got ${got}` +
        `\n     quote ${quote.source}${quote.skewBps ? ` +${quote.skewBps / 100}% skew` : ''}, gap to CoinGecko ${gapPct(signed, quote).toFixed(2)}%, ${sent.computeUnits} CU\n     ${explorer(sent.signature)}`,
    );
    results.push({ scenario: scenario.id, token: scenario.symbol, expected: scenario.expectedError ?? 'pass', got, quoteSource: quote.source, gapPct: gapPct(signed, quote), signature: sent.signature, explorer: explorer(sent.signature) });
    if (!sent.error) bought = { scenario, userBase, amount: BigInt(quote.outAmount) };
  }

  // 4. A guarded exit of half of what the passing scenario bought.
  if (bought) {
    const { scenario, userBase } = bought;
    const amount = bought.amount / 2n;
    const [signed, quote] = await Promise.all([
      api(`/api/attest?cluster=devnet&scenario=${scenario.id}`),
      api(`/api/quote?scenario=${scenario.id}&amount=${amount}&side=sell`),
    ]);
    const before = (await getAccount(connection, userQuote, 'confirmed')).amount;
    const sent = await send([
      attestationIx(signed),
      await program.methods
        .exitBegin()
        .accountsStrict({ user: user.publicKey, rules, userBaseAccount: userBase, userQuoteAccount: userQuote, instructions: SYSVAR_INSTRUCTIONS_PUBKEY })
        .instruction(),
      demoSwap(scenario, registry, SELL, amount, BigInt(quote.priceNum), BigInt(quote.priceDen), userBase, userQuote),
      await program.methods.exitEnd().accountsStrict({ rules, userBaseAccount: userBase, userQuoteAccount: userQuote }).instruction(),
    ]);
    const after = (await getAccount(connection, userQuote, 'confirmed')).amount;
    const ok = !sent.error && after > before;
    if (!ok) failures++;
    console.log(`${ok ? 'OK  ' : 'FAIL'} guarded exit    ${scenario.symbol.padEnd(8)} got ${sent.error ?? 'pass'}, received ${(Number(after - before) / 1e9).toFixed(6)} demo SOL\n     ${explorer(sent.signature)}`);
    results.push({ scenario: 'guarded exit', token: scenario.symbol, expected: 'pass', got: sent.error ?? 'pass', signature: sent.signature, explorer: explorer(sent.signature) });
  }

  // What is left of the SOL goes back to the faucet.
  const balance = await connection.getBalance(user.publicKey);
  if (balance > 10_000) {
    await send([SystemProgram.transfer({ fromPubkey: user.publicKey, toPubkey: new PublicKey(registry.operator), lamports: balance - 5_000 })]);
    console.log(`\nreturned ${((balance - 5_000) / 1e9).toFixed(6)} SOL to the faucet`);
  }

  mkdirSync('target', { recursive: true });
  writeFileSync('target/judge-check.json', JSON.stringify({ at: new Date().toISOString(), wallet: user.publicKey.toBase58(), results }, null, 2) + '\n');
  console.log(`\n${failures ? `${failures} FAILED` : 'all scenarios behaved as expected'}; details in target/judge-check.json`);
  if (failures) process.exit(1);
}

main().catch((e) => {
  console.error(`\nFAILED: ${e.message}`);
  process.exit(1);
});
