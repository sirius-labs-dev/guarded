// Which pools the backend should watch for this installation, and how alarms are merged.
// Pure, so it is tested without a device.

export interface WatchedToken {
  /** The real (mainnet) token. */
  mint: string
  symbol: string | null
  name: string | null
  imageUrl: string | null
  addedAt: number
}

export interface WatchRequest {
  cluster: 'mainnet' | 'devnet'
  mint: string
  symbol?: string
  /** Devnet demo pools only: the pool's quote vault, which the backend reads on-chain. */
  quoteVault?: string
}

export interface AlarmAlert {
  at: number
  cluster: 'mainnet' | 'devnet'
  mint: string
  symbol?: string
  kind: 'liquidity_drop' | 'price_drop'
  dropPct: number
  windowSec: number
  from: number
  to: number
  title: string
  body: string
}

interface HeldToken {
  mint: string
  mirrorMint: string
  symbol: string
}

interface PoolOfMirror {
  mirrorMint: string
  poolQuoteVault: string
}

const MAX_WATCHES = 50

/**
 * A token bought in judge mode is watched twice: its devnet demo pool (the one a guarded
 * exit would use) and the real token on CoinGecko's live stream. A token the user asked
 * to watch from a report is watched on CoinGecko's stream.
 */
export function buildWatches(watched: WatchedToken[], held: HeldToken[], pools: PoolOfMirror[]): WatchRequest[] {
  const byKey = new Map<string, WatchRequest>()
  const add = (watch: WatchRequest) => {
    const key = `${watch.cluster}:${watch.mint}`
    if (!byKey.has(key)) {
      byKey.set(key, watch)
    }
  }
  for (const token of held) {
    const pool = pools.find((item) => item.mirrorMint === token.mirrorMint)
    if (pool) {
      add({ cluster: 'devnet', mint: token.mirrorMint, quoteVault: pool.poolQuoteVault, symbol: token.symbol })
    }
    add({ cluster: 'mainnet', mint: token.mint, symbol: token.symbol })
  }
  for (const token of watched) {
    add({ cluster: 'mainnet', mint: token.mint, ...(token.symbol ? { symbol: token.symbol } : {}) })
  }
  return [...byKey.values()].slice(0, MAX_WATCHES)
}

const MAX_ALERTS = 50
const alertKey = (alert: AlarmAlert) => `${alert.at}:${alert.cluster}:${alert.mint}:${alert.kind}`

/** Adds alarms the device has not seen yet. Newest first. */
export function mergeAlerts(known: AlarmAlert[], incoming: AlarmAlert[]): { all: AlarmAlert[]; fresh: AlarmAlert[] } {
  const seen = new Set(known.map(alertKey))
  const fresh: AlarmAlert[] = []
  for (const alert of incoming) {
    if (!seen.has(alertKey(alert))) {
      seen.add(alertKey(alert))
      fresh.push(alert)
    }
  }
  const all = [...fresh, ...known].sort((a, b) => b.at - a.at).slice(0, MAX_ALERTS)
  return { all, fresh }
}

/** "3 min ago", for a list of alarms. */
export function timeAgo(at: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000))
  if (seconds < 60) {
    return 'just now'
  }
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) {
    return `${minutes} min ago`
  }
  const hours = Math.round(minutes / 60)
  if (hours < 48) {
    return `${hours} h ago`
  }
  return `${Math.round(hours / 24)} days ago`
}
