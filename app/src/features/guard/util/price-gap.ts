// The price check of guard_end, computed the way the program computes it.

export interface PriceFraction {
  /** Smallest quote units ... */
  num: bigint
  /** ... per this many smallest token units. */
  den: bigint
}

/**
 * How far the price you would get is from the attested CoinGecko price, in percent.
 * The program compares `spent * attested.den` with `attested.num * received`; a quote of
 * `num` quote units for `den` token units stands for spent and received here.
 */
export function priceGapPct(executed: PriceFraction, attested: PriceFraction): number {
  const lhs = executed.num * attested.den
  const rhs = attested.num * executed.den
  if (rhs === 0n) {
    return Number.POSITIVE_INFINITY
  }
  const gap = lhs > rhs ? lhs - rhs : rhs - lhs
  return Number((gap * 1_000_000n) / rhs) / 10_000
}

/** True when the price is worse for a buyer (more quote per token) than the attested one. */
export function paysMore(executed: PriceFraction, attested: PriceFraction): boolean {
  return executed.num * attested.den > attested.num * executed.den
}

/** The same gap from two plain prices, for a preview before a snapshot is fetched. */
export function priceGapFromPrices(price: number, reference: number): number {
  return reference > 0 ? (Math.abs(price - reference) / reference) * 100 : Number.POSITIVE_INFINITY
}
