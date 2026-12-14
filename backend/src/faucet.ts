// The judge faucet (devnet only): what a judge's wallet needs to try a guarded buy.
//
// One claim sends a little devnet SOL for fees and mints demo quote tokens to spend in
// the demo pools. SOL is given once per wallet; the demo tokens have no value and can be
// topped up when a wallet runs low.
//
// What keeps the faucet from being emptied, strongest first:
//   - Once per wallet, read from the chain: a wallet that already holds a demo-token
//     account has claimed.
//   - A daily total, read from the chain: every first claim carries a memo, and the
//     faucet counts its own first claims of the last 24 hours before paying another.
//     Only transactions the faucet paid for count, so nobody else can add to the total.
//     Neither of these two needs a database, and neither starts again after a restart.
//   - Per caller (network address) and per wallet, held in memory: they slow one
//     source down, and start again when the process restarts.

import { createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, TransactionInstruction } from '@solana/web3.js';

import { HttpError } from './config.js';
import { operatorKeypair, readyRegistry } from './judge.js';
import { rpc } from './solana.js';

const CLUSTER = 'devnet' as const;
/** Kept back so the faucet can always pay its own fees. */
const RESERVE_LAMPORTS = 5_000_000n;
/** Rent of the wallet's demo-token account, paid by the faucet on a first claim. */
const TOKEN_ACCOUNT_RENT = 2_039_280n;
const FEE = 5_000n;

const DAY_MS = 86_400_000;
const setting = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 && process.env[name]?.trim() ? value : fallback;
};

export const LIMITS = {
  /** First claims (the ones that send SOL and pay for a token account) the whole faucet gives per day. */
  firstClaimsPerDay: () => setting('FAUCET_DAILY_FIRST_CLAIMS', 20),
  /** Claims of any kind one caller (network address) may make per day. */
  claimsPerCallerPerDay: () => setting('FAUCET_CLAIMS_PER_IP_PER_DAY', 6),
  /** Seconds a wallet must wait between two claims. */
  walletCooldownSec: 60,
};

const MEMO_PROGRAM = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
/** Written into every first claim, so the faucet can count them in its own history. */
export const FIRST_CLAIM_MEMO = 'guarded-faucet:first';
const TOP_UP_MEMO = 'guarded-faucet:top-up';
const memo = (text: string) => new TransactionInstruction({ programId: MEMO_PROGRAM, keys: [], data: Buffer.from(text, 'utf8') });

export type WalletState = {
  /** Lamports in the wallet. */
  lamports: bigint;
  /** Demo quote tokens in the wallet's account; null when the account does not exist. */
  quoteBalance: bigint | null;
  /** Lamports in the faucet. */
  faucetLamports: bigint;
};

export type Plan = { kind: 'first' | 'top-up'; lamports: bigint; quoteUnits: bigint };

/**
 * What a claim gives, from the chain's state alone. Throws when the wallet has nothing
 * to claim or the faucet cannot pay.
 */
export function planClaim(state: WalletState, gift: { sol: number; quote: number }, quoteDecimals: number): Plan {
  const solUnits = BigInt(Math.round(gift.sol * LAMPORTS_PER_SOL));
  const fullQuote = BigInt(gift.quote) * 10n ** BigInt(quoteDecimals);
  let plan: Plan;
  if (state.quoteBalance === null) {
    // A wallet that already has enough SOL for fees keeps its own; the faucet's SOL is scarce.
    plan = { kind: 'first', lamports: state.lamports >= solUnits ? 0n : solUnits, quoteUnits: fullQuote };
  } else {
    if (state.quoteBalance * 10n >= fullQuote) {
      throw new HttpError(409, 'this wallet has already used the faucet and still has demo funds');
    }
    plan = { kind: 'top-up', lamports: 0n, quoteUnits: fullQuote - state.quoteBalance };
  }
  const cost = plan.lamports + (plan.kind === 'first' ? TOKEN_ACCOUNT_RENT : 0n) + FEE;
  if (state.faucetLamports < cost + RESERVE_LAMPORTS) throw new HttpError(503, 'the faucet is empty; ask the team for devnet SOL');
  return plan;
}

// ---------------------------------------------------------------- limits (in memory)

/** First claims this process paid: when, and the transaction, so the chain's list is not counted twice. */
const firstClaims: { at: number; signature: string }[] = [];
const byCaller = new Map<string, number[]>();
const byWallet = new Map<string, number>();
const inFlight = new Set<string>();

function recent(times: number[], windowMs: number, now: number): number[] {
  while (times.length && now - times[0] > windowMs) times.shift();
  return times;
}

/** For tests. */
export function resetFaucetLimits() {
  firstClaims.length = 0;
  byCaller.clear();
  byWallet.clear();
  inFlight.clear();
  paidByFaucet.clear();
}

export function checkLimits(wallet: string, caller: string | null, now = Date.now()) {
  const last = byWallet.get(wallet);
  if (last !== undefined && now - last < LIMITS.walletCooldownSec * 1000) {
    throw new HttpError(429, 'this wallet just used the faucet; wait a minute');
  }
  if (caller && recent(byCaller.get(caller) ?? [], DAY_MS, now).length >= LIMITS.claimsPerCallerPerDay()) {
    throw new HttpError(429, 'too many faucet claims from this network today');
  }
}

function record(wallet: string, caller: string | null, plan: Plan, signature: string, now = Date.now()) {
  byWallet.set(wallet, now);
  if (byWallet.size > 5_000) byWallet.delete(byWallet.keys().next().value as string);
  if (caller) {
    const times = byCaller.get(caller) ?? [];
    times.push(now);
    byCaller.set(caller, times);
    if (byCaller.size > 5_000) byCaller.delete(byCaller.keys().next().value as string);
  }
  if (plan.kind === 'first') {
    while (firstClaims.length && now - firstClaims[0].at > DAY_MS) firstClaims.shift();
    firstClaims.push({ at: now, signature });
    paidByFaucet.set(signature, true);
  }
}

// ---------------------------------------------------------------- the daily total (from the chain)

type HistoryEntry = { signature: string; blockTime: number | null; err: unknown; memo: string | null };
const PAGE = 200;
const MAX_PAGES = 5;

/**
 * The first claims in one page of the faucet's transaction history (newest first), by
 * signature. `done` is true once the page reaches back past `sinceSec`.
 */
export function findFirstClaims(entries: HistoryEntry[], sinceSec: number): { signatures: string[]; done: boolean } {
  const signatures: string[] = [];
  for (const entry of entries) {
    // An entry without a time is too new to have one; it counts as recent.
    if (entry.blockTime !== null && entry.blockTime < sinceSec) return { signatures, done: true };
    if (!entry.err && typeof entry.memo === 'string' && entry.memo.includes(FIRST_CLAIM_MEMO)) signatures.push(entry.signature);
  }
  return { signatures, done: false };
}

/** Signatures already looked up: true when the faucet itself paid for that transaction. */
const paidByFaucet = new Map<string, boolean>();
/** Transactions looked up per claim, at most. More unknown ones than this stops the claim. */
const MAX_LOOKUPS = 40;

/**
 * Anyone can write a memo, and any transaction can mention the faucet's address. Such a
 * transaction would show up in the faucet's history with the marker text, so a marker only
 * counts when the faucet was the fee payer, which means it signed the transaction.
 */
async function wasPaidByFaucet(signature: string, operator: string): Promise<boolean> {
  const known = paidByFaucet.get(signature);
  if (known !== undefined) return known;
  const tx = await rpc(CLUSTER, 'getTransaction', [signature, { encoding: 'json', commitment: 'confirmed', maxSupportedTransactionVersion: 0 }]);
  // Listed but not readable yet: counted, and looked up again next time.
  if (!tx) return true;
  const ours = tx.transaction?.message?.accountKeys?.[0] === operator;
  if (paidByFaucet.size > 5_000) paidByFaucet.clear();
  paidByFaucet.set(signature, ours);
  return ours;
}

/** The first claims the faucet paid in the last 24 hours, by its own history on the chain. */
export async function firstClaimsToday(operator: string, now = Date.now()): Promise<Set<string>> {
  const sinceSec = Math.floor((now - DAY_MS) / 1000);
  const marked: string[] = [];
  let before: string | undefined;
  let complete = false;
  for (let page = 0; page < MAX_PAGES && !complete; page++) {
    const entries: HistoryEntry[] = await rpc(CLUSTER, 'getSignaturesForAddress', [operator, { limit: PAGE, commitment: 'confirmed', ...(before ? { before } : {}) }]);
    const { signatures, done } = findFirstClaims(entries, sinceSec);
    marked.push(...signatures);
    complete = done || entries.length < PAGE;
    before = entries[entries.length - 1]?.signature;
  }
  // More history in one day than there are pages to read, or more marked transactions than
  // the faucet could have made: stop rather than guess.
  const unknown = marked.filter((signature) => !paidByFaucet.has(signature)).length;
  if (!complete || unknown > MAX_LOOKUPS) throw new HttpError(503, 'the faucet could not check its own history; try again later');
  const found = new Set<string>();
  for (const signature of marked) if (await wasPaidByFaucet(signature, operator)) found.add(signature);
  return found;
}

// Claims run one after another, so two cannot both pass the daily check at once.
let queue: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work, work);
  queue = run.catch(() => undefined);
  return run;
}

// ---------------------------------------------------------------- the claim

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Signs with the operator key, sends, and waits until the cluster has confirmed it. */
export async function sendAsOperator(instructions: TransactionInstruction[]): Promise<string> {
  const operator = operatorKeypair();
  if (!operator) throw new HttpError(503, 'the judge-mode operator key is not configured on this backend');
  const latest = (await rpc(CLUSTER, 'getLatestBlockhash', [{ commitment: 'confirmed' }])).value;
  const tx = new Transaction({ feePayer: operator.publicKey, blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight });
  tx.add(...instructions);
  tx.sign(operator);
  const signature: string = await rpc(CLUSTER, 'sendTransaction', [
    tx.serialize().toString('base64'),
    { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 5 },
  ]);
  for (let attempt = 0; attempt < 40; attempt++) {
    const status = (await rpc(CLUSTER, 'getSignatureStatuses', [[signature]])).value[0];
    if (status?.err) throw new HttpError(502, 'the transaction failed on devnet');
    if (status && (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized')) return signature;
    await sleep(700);
  }
  throw new HttpError(504, 'devnet did not confirm the transaction in time; try again');
}

export async function readWalletState(wallet: PublicKey, quoteAccount: PublicKey, operator: PublicKey): Promise<WalletState> {
  const result = await rpc(CLUSTER, 'getMultipleAccounts', [
    [wallet.toBase58(), quoteAccount.toBase58(), operator.toBase58()],
    { encoding: 'base64', commitment: 'confirmed' },
  ]);
  const [walletAccount, tokenAccount, operatorAccount] = result.value;
  const tokenData = tokenAccount ? Buffer.from(tokenAccount.data[0], 'base64') : null;
  return {
    lamports: BigInt(walletAccount?.lamports ?? 0),
    quoteBalance: tokenData && tokenData.length >= 72 ? tokenData.readBigUInt64LE(64) : null,
    faucetLamports: BigInt(operatorAccount?.lamports ?? 0),
  };
}

export async function claim(address: string, caller: string | null) {
  const registry = readyRegistry();
  const operator = operatorKeypair();
  if (!operator || operator.publicKey.toBase58() !== registry.operator) {
    throw new HttpError(503, 'the faucet is not configured on this backend');
  }
  let wallet: PublicKey;
  try {
    wallet = new PublicKey(address);
  } catch {
    throw new HttpError(400, 'address must be a Solana wallet address');
  }
  if (!PublicKey.isOnCurve(wallet.toBytes())) throw new HttpError(400, 'address must be a wallet, not a program address');

  checkLimits(address, caller);
  if (inFlight.has(address)) throw new HttpError(429, 'a claim for this wallet is already on its way');
  inFlight.add(address);
  return oneAtATime(async () => {
    const quoteMint = new PublicKey(registry.quote.mint);
    const quoteAccount = getAssociatedTokenAddressSync(quoteMint, wallet);
    const state = await readWalletState(wallet, quoteAccount, operator.publicKey);
    const plan = planClaim(state, registry.faucet, registry.quote.decimals);
    if (plan.kind === 'first') {
      // The chain is the record. Claims this process just paid are added when the RPC does
      // not show them yet. A history that cannot be read stops the claim.
      const now = Date.now();
      const onChain = await firstClaimsToday(registry.operator, now);
      const notYetShown = firstClaims.filter((c) => now - c.at <= DAY_MS && !onChain.has(c.signature)).length;
      if (onChain.size + notYetShown >= LIMITS.firstClaimsPerDay()) {
        throw new HttpError(429, "the faucet has given out today's share of devnet SOL; try again tomorrow");
      }
    }

    const instructions: TransactionInstruction[] = [];
    if (plan.lamports > 0n) {
      instructions.push(SystemProgram.transfer({ fromPubkey: operator.publicKey, toPubkey: wallet, lamports: plan.lamports }));
    }
    instructions.push(
      createAssociatedTokenAccountIdempotentInstruction(operator.publicKey, quoteAccount, wallet, quoteMint),
      createMintToInstruction(quoteMint, quoteAccount, operator.publicKey, plan.quoteUnits),
      memo(plan.kind === 'first' ? FIRST_CLAIM_MEMO : TOP_UP_MEMO),
    );
    const signature = await sendAsOperator(instructions);
    record(address, caller, plan, signature);
    return {
      cluster: CLUSTER,
      kind: plan.kind,
      signature,
      /** Devnet SOL sent, for fees. */
      sol: Number(plan.lamports) / LAMPORTS_PER_SOL,
      /** Demo quote tokens minted. They have no value. */
      quote: Number(plan.quoteUnits) / 10 ** registry.quote.decimals,
      quoteSymbol: registry.quote.symbol,
      quoteAccount: quoteAccount.toBase58(),
      explorer: `https://explorer.solana.com/tx/${signature}?cluster=devnet`,
    };
  }).finally(() => inFlight.delete(address));
}
