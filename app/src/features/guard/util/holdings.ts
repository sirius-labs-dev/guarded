import type { TradeOutcome } from '@/features/guard/data-access/trade'

export interface Holding {
  scenarioId: string
  /** The real token. */
  mint: string
  mirrorMint: string
  symbol: string
  decimals: number
  /** Smallest units still held, as far as this device knows. */
  amount: string
}

/** What the passed trades on this device add up to, per token. */
export function holdingsFrom(history: TradeOutcome[]): Holding[] {
  const byMint = new Map<string, Holding & { units: bigint }>()
  for (const outcome of [...history].reverse()) {
    if (outcome.status !== 'passed') {
      continue
    }
    const entry = byMint.get(outcome.mirrorMint) ?? {
      amount: '0',
      decimals: outcome.decimals,
      mint: outcome.mint,
      mirrorMint: outcome.mirrorMint,
      scenarioId: outcome.scenarioId,
      symbol: outcome.symbol,
      units: 0n,
    }
    if (outcome.side === 'buy') {
      entry.units += BigInt(outcome.amountOut)
    } else {
      // An exit sells what the wallet holds, which can be more than this device saw being bought
      // (tokens from before a reinstall). The count stops at zero, so a later buy is held again.
      const sold = BigInt(outcome.amountIn)
      entry.units = sold > entry.units ? 0n : entry.units - sold
    }
    byMint.set(outcome.mirrorMint, entry)
  }
  return [...byMint.values()]
    .filter((entry) => entry.units > 0n)
    .map(({ units, ...rest }) => ({ ...rest, amount: units.toString() }))
}
