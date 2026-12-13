// The shape of GET /api/report (backend/src/report.ts).

export type CheckStatus = 'ok' | 'warn' | 'danger' | 'unknown'

export interface ReportCheck {
  id: string
  title: string
  status: CheckStatus
  text: string
  value: number | string | null
  /** The CoinGecko endpoint (or chain read) the figure came from. */
  source: string
  enforced: 'live' | 'attested' | 'info'
  onChain?: boolean
}

/** The figures the user's rules are compared with. null means unknown. */
export interface ReportFacts {
  mintAuthorityActive: boolean | null
  freezeAuthorityActive: boolean | null
  blockedExtensions: string[] | null
  tokenProgram: 'spl-token' | 'token-2022' | null
  top10Pct: number | null
  poolCreatedAt: number | null
  liquiditySol: number | null
  priceSol: number | null
}

export interface Report {
  mint: string
  resolvedFromPool: boolean
  name: string | null
  symbol: string | null
  decimals: number | null
  imageUrl: string | null
  verdict: 'ok' | 'caution' | 'danger'
  guardable: boolean
  checks: ReportCheck[]
  facts: ReportFacts
  chart: { points: [number, number][]; changePct: number | null; source: string }
  price: { sol: number | null; usd: number | null; change: Record<string, string> | null }
  pool: {
    address: string | null
    name: string | null
    dex: string | null
    createdAt: number | null
    reserveUsd: number | null
    reserveSol: number | null
    lockedLiquidityPct: number | null
    volumeUsd: { h1: number | null; h24: number | null }
  } | null
  holders: { count: number | null; top10Pct: number | null; updatedAt: string | null } | null
  gtScore: number | null
  attribution: string
  fetchedAt: string
}
