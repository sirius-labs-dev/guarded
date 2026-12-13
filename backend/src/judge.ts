// Judge mode: how a judge can try the guard on devnet with test funds.
//
// CoinGecko has data for mainnet tokens only, and Jupiter's pools do not exist on devnet.
// So each scenario pairs a REAL mainnet token (its report and its attestation are made
// from real CoinGecko data) with a MIRROR of it on devnet: a mint with the same decimals
// and a demo pool. The guard program is the same one in both cases.
//
// The registry (judge-mode.devnet.json) lists public addresses only. It is written by
// scripts/judge-setup.ts, which creates the devnet accounts.

import { Keypair } from '@solana/web3.js';

import registryJson from '../judge-mode.devnet.json' with { type: 'json' };
import { config, HttpError, parseSecret } from './config.js';

export type Scenario = {
  id: string;
  title: string;
  summary: string;
  expect: 'pass' | 'reject';
  /** The guard program's error name when the buy is rejected. */
  expectedError: string | null;
  /** The real mainnet token the CoinGecko data belongs to. */
  realMint: string;
  symbol: string;
  name: string;
  decimals: number;
  /** Its devnet stand-in. */
  mirrorMint: string;
  mirrorTokenProgram: string;
  pool: string;
  poolBaseVault: string;
  poolQuoteVault: string;
  /** True when the mirror's mint authority was left live on purpose. */
  mirrorMintAuthorityLive: boolean;
  /** The demo pool charges this much more than the live quote (basis points). */
  priceSkewBps: number;
};

export type Registry = {
  cluster: 'devnet';
  createdAt: string | null;
  guardProgram: string;
  demoSwapProgram: string;
  /** Creator of the demo pools, mint authority of the demo quote token, faucet payer. */
  operator: string | null;
  /** The quote token of the demo pools: a mintable stand-in for SOL. */
  quote: { mint: string; symbol: string; name: string; decimals: number } | null;
  /** What one faucet claim gives: devnet SOL for fees, and demo quote tokens to spend. */
  faucet: { sol: number; quote: number };
  scenarios: Scenario[];
};

let registry = registryJson as Registry;

export const getRegistry = (): Registry => registry;

/** For tests. */
export function setRegistry(next: Registry) {
  registry = next;
}

/** The registry once judge mode has been set up; 503 before that. */
export function readyRegistry(): Registry & { operator: string; quote: NonNullable<Registry['quote']> } {
  if (!registry.operator || !registry.quote || registry.scenarios.length === 0) {
    throw new HttpError(503, 'judge mode has not been set up on this backend');
  }
  return registry as Registry & { operator: string; quote: NonNullable<Registry['quote']> };
}

export function findScenario(id: string | null | undefined): Scenario {
  const scenario = readyRegistry().scenarios.find((s) => s.id === id);
  if (!scenario) throw new HttpError(404, `no judge-mode scenario is called "${id}"; see /api/scenarios`);
  return scenario;
}

let operator: Keypair | null | undefined;

/** The operator's signing key, from JUDGE_OPERATOR_SECRET. Devnet only; null when not configured. */
export function operatorKeypair(): Keypair | null {
  if (operator === undefined) {
    const secret = config.judgeOperatorSecret();
    operator = secret ? Keypair.fromSeed(parseSecret(secret)) : null;
  }
  return operator;
}

/** For tests. */
export function resetOperator() {
  operator = undefined;
}
