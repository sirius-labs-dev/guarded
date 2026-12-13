// The user's safety limits. They live on-chain in the user's rules account, which the
// guard program reads inside every guarded transaction.

export interface Rules {
  /** Minimum SOL on the SOL side of the pool. */
  minLiquiditySol: number
  /** Minimum age of the pool, in seconds. */
  minPoolAgeSecs: number
  /** Maximum share of the supply held by the 10 largest wallets, in percent. */
  maxTop10Pct: number
  /** Maximum gap between the price you get and CoinGecko's price, in percent. */
  maxPriceGapPct: number
  /** Guarded exit: how far below CoinGecko's price a sell may execute, in percent. */
  maxExitSlippagePct: number
}

/** Used until the user saves rules of their own. */
export const DEFAULT_RULES: Rules = {
  maxExitSlippagePct: 15,
  maxPriceGapPct: 5,
  maxTop10Pct: 50,
  minLiquiditySol: 50,
  minPoolAgeSecs: 3 * 86_400,
}

/** The limits as stored on-chain: basis points, seconds and the quote token's smallest unit. */
export interface OnChainLimits {
  minLiquidity: bigint
  minPoolAgeSecs: number
  maxTop10Bps: number
  maxPriceDeviationBps: number
  maxExitSlippageBps: number
}

/** The quote token (SOL, or demo SOL on devnet) has 9 decimals. */
const QUOTE_UNITS = 1_000_000_000

export function rulesFromAccount(account: OnChainLimits): Rules {
  return {
    maxExitSlippagePct: account.maxExitSlippageBps / 100,
    maxPriceGapPct: account.maxPriceDeviationBps / 100,
    maxTop10Pct: account.maxTop10Bps / 100,
    minLiquiditySol: Number(account.minLiquidity) / QUOTE_UNITS,
    minPoolAgeSecs: account.minPoolAgeSecs,
  }
}

export function rulesToOnChain(rules: Rules): OnChainLimits {
  return {
    maxExitSlippageBps: Math.round(rules.maxExitSlippagePct * 100),
    maxPriceDeviationBps: Math.round(rules.maxPriceGapPct * 100),
    maxTop10Bps: Math.round(rules.maxTop10Pct * 100),
    minLiquidity: BigInt(Math.round(rules.minLiquiditySol * QUOTE_UNITS)),
    minPoolAgeSecs: Math.round(rules.minPoolAgeSecs),
  }
}
