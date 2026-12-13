// The judge faucet (devnet only): what a judge's wallet needs to try a guarded buy.
//
// One claim sends a little devnet SOL for fees and mints demo quote tokens to spend in
// the demo pools. SOL is given once per wallet; the demo tokens have no value and can be
// topped up when a wallet runs low.
//
// "Once per wallet" is read from the chain: a wallet that already holds a demo-token
// account has claimed. That works on any host without a database. On top of that there
// are limits per caller and for the faucet as a whole, held in memory.

import { createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, type TransactionInstruction } from '@solana/web3.js';

import { HttpError } from './config.js';
import { operatorKeypair, readyRegistry } from './judge.js';
import { rpc } from './solana.js';

const CLUSTER = 'devnet' as const;
/** Kept back so the faucet can always pay its own fees. */
const RESERVE_LAMPORTS = 5_000_000n;
/** Rent of the wallet's demo-token account, paid by the faucet on a first claim. */
const TOKEN_ACCOUNT_RENT = 2_039_280n;
const FEE = 5_000n;

export const LIMITS = {
  /** First claims (the ones that send SOL) the whole faucet gives per hour. */
  firstClaimsPerHour: 30,
  /** Claims of any kind one caller (IP address) may make per day. */
  claimsPerCallerPerDay: 6,
  /** Seconds a wallet must wait between two claims. */
  walletCooldownSec: 60,
};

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

const firstClaims: number[] = [];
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
}

export function checkLimits(wallet: string, caller: string | null, now = Date.now()) {
  const last = byWallet.get(wallet);
  if (last !== undefined && now - last < LIMITS.walletCooldownSec * 1000) {
    throw new HttpError(429, 'this wallet just used the faucet; wait a minute');
  }
  if (caller && recent(byCaller.get(caller) ?? [], 86_400_000, now).length >= LIMITS.claimsPerCallerPerDay) {
    throw new HttpError(429, 'too many faucet claims from this network today');
  }
}

function record(wallet: string, caller: string | null, plan: Plan, now = Date.now()) {
  byWallet.set(wallet, now);
  if (byWallet.size > 5_000) byWallet.delete(byWallet.keys().next().value as string);
  if (caller) {
    const times = byCaller.get(caller) ?? [];
    times.push(now);
    byCaller.set(caller, times);
    if (byCaller.size > 5_000) byCaller.delete(byCaller.keys().next().value as string);
  }
  if (plan.kind === 'first') firstClaims.push(now);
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
  try {
    const quoteMint = new PublicKey(registry.quote.mint);
    const quoteAccount = getAssociatedTokenAddressSync(quoteMint, wallet);
    const state = await readWalletState(wallet, quoteAccount, operator.publicKey);
    const plan = planClaim(state, registry.faucet, registry.quote.decimals);
    if (plan.kind === 'first' && recent(firstClaims, 3_600_000, Date.now()).length >= LIMITS.firstClaimsPerHour) {
      throw new HttpError(429, 'the faucet has given out its hourly share; try again later');
    }

    const instructions: TransactionInstruction[] = [];
    if (plan.lamports > 0n) {
      instructions.push(SystemProgram.transfer({ fromPubkey: operator.publicKey, toPubkey: wallet, lamports: plan.lamports }));
    }
    instructions.push(
      createAssociatedTokenAccountIdempotentInstruction(operator.publicKey, quoteAccount, wallet, quoteMint),
      createMintToInstruction(quoteMint, quoteAccount, operator.publicKey, plan.quoteUnits),
    );
    const signature = await sendAsOperator(instructions);
    record(address, caller, plan);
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
  } finally {
    inFlight.delete(address);
  }
}
