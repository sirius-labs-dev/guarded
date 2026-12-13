// Judge mode: the devnet mirror tokens and demo pools the backend offers, and the calls
// a guarded trade needs from it (the signed CoinGecko snapshot, the quote, the faucet).

import { useQuery } from '@tanstack/react-query'

import { BACKEND_URL } from '@/features/core/config'
import { backendFetch } from '@/features/guard/data-access/backend'

export interface Scenario {
  id: string
  title: string
  summary: string
  expect: 'pass' | 'reject'
  /** The guard program's error name when the buy is rejected. */
  expectedError: string | null
  /** The real mainnet token the CoinGecko data belongs to. */
  realMint: string
  symbol: string
  name: string
  decimals: number
  /** Its devnet stand-in. */
  mirrorMint: string
  mirrorTokenProgram: string
  pool: string
  poolBaseVault: string
  poolQuoteVault: string
  mirrorMintAuthorityLive: boolean
  priceSkewBps: number
}

export interface JudgeRegistry {
  ready: boolean
  /** The key whose snapshots a devnet rules account has to trust. */
  attestor: string | null
  faucetEnabled: boolean
  guardProgram: string
  demoSwapProgram: string
  /** Creator of the demo pools. */
  operator: string | null
  quote: { mint: string; symbol: string; name: string; decimals: number } | null
  faucet: { sol: number; quote: number }
  scenarios: Scenario[]
}

/** A registry that is set up: these fields are present. */
export type ReadyRegistry = JudgeRegistry & {
  attestor: string
  operator: string
  quote: NonNullable<JudgeRegistry['quote']>
}

export const isReady = (registry: JudgeRegistry | undefined): registry is ReadyRegistry =>
  !!registry && registry.ready && !!registry.attestor && !!registry.operator && !!registry.quote

export function useScenarios() {
  return useQuery({
    queryFn: () => backendFetch<JudgeRegistry>('/api/scenarios'),
    queryKey: ['scenarios', BACKEND_URL],
    staleTime: 5 * 60_000,
  })
}

export interface Attestation {
  /** The mint inside the snapshot: the devnet mirror. */
  mint: string
  /** The real token the CoinGecko figures belong to. */
  dataMint: string
  attestor: string
  /** The 80-byte snapshot and its Ed25519 signature, base64. */
  message: string
  signature: string
  decimals: number
  fields: {
    slot: number
    expirySlot: number
    priceNum: string
    priceDen: string
    priceSol: number
    top10Bps: number
    poolCreatedAt: number
    sellSharePct: number
    gtScore: number
    rawHash: string
  }
  attribution: string
}

export const fetchAttestation = (scenarioId: string) =>
  backendFetch<Attestation>(`/api/attest?cluster=devnet&scenario=${encodeURIComponent(scenarioId)}`)

export type Side = 'buy' | 'sell'

export interface Quote {
  side: Side
  mint: string
  inAmount: string
  outAmount: string
  /** `priceNum` smallest SOL units trade for `priceDen` smallest token units. */
  priceNum: string
  priceDen: string
  priceSol: number
  decimals: number
  source: 'jupiter' | 'coingecko'
  route: string[]
  priceImpactPct: number | null
  skewBps: number
}

export function fetchQuote(input: { scenario?: string; mint?: string; amount: bigint; side: Side }) {
  const target = input.scenario ? `scenario=${encodeURIComponent(input.scenario)}` : `mint=${input.mint}`
  return backendFetch<Quote>(`/api/quote?${target}&amount=${input.amount}&side=${input.side}`)
}

export interface FaucetClaim {
  kind: 'first' | 'top-up'
  signature: string
  sol: number
  quote: number
  quoteSymbol: string
  explorer: string
}

export const claimFaucet = (address: string) =>
  backendFetch<FaucetClaim>('/api/faucet', {
    body: JSON.stringify({ address }),
    headers: { 'content-type': 'application/json' },
    method: 'POST',
  })
