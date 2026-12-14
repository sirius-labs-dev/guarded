// What a swap would get, right now.
//
// Mainnet mode shows this next to the report. In judge mode the devnet demo pool fills
// at exactly this price, so a devnet buy is priced like the real token: Jupiter's live
// mainnet quote for the real token, or CoinGecko's pool price when Jupiter cannot quote.

import { priceFraction } from './attestation.js';
import { ATTRIBUTION, config, HttpError, WSOL } from './config.js';
import { loadToken, poolPrice } from './token.js';

export type Side = 'buy' | 'sell';

export type Quote = {
  side: Side;
  /** The real mainnet token that was priced. */
  mint: string;
  /** Smallest units: SOL for a buy, the token for a sell. */
  inAmount: string;
  /** Smallest units: the token for a buy, SOL for a sell. */
  outAmount: string;
  /** `priceNum` smallest SOL units trade for `priceDen` smallest token units. */
  priceNum: string;
  priceDen: string;
  /** SOL per whole token at this quote. */
  priceSol: number;
  decimals: number;
  source: 'jupiter' | 'coingecko';
  /** The pools Jupiter would route through; empty for a CoinGecko price. */
  route: string[];
  priceImpactPct: number | null;
  /** Judge-mode scenarios only: how much worse than the live quote this demo pool fills. */
  skewBps: number;
  /** Present when the price came from CoinGecko, as the attribution guide asks. */
  attribution?: string;
};

const MAX_AMOUNT = 10n ** 18n;

export function parseAmount(text: string | null): bigint {
  if (!text || !/^[0-9]{1,19}$/.test(text)) throw new HttpError(400, 'amount must be a whole number of smallest units');
  const amount = BigInt(text);
  if (amount <= 0n || amount > MAX_AMOUNT) throw new HttpError(400, 'amount is out of range');
  return amount;
}

/** Makes a quote worse for the user by `skewBps`: less comes out for the same amount in. */
export function applySkew(outAmount: bigint, skewBps: number): bigint {
  return skewBps > 0 ? (outAmount * 10_000n) / BigInt(10_000 + skewBps) : outAmount;
}

async function jupiter(mint: string, side: Side, amount: bigint): Promise<{ out: bigint; route: string[]; impact: number | null } | null> {
  const [input, output] = side === 'buy' ? [WSOL, mint] : [mint, WSOL];
  const url =
    `${config.jupiterBase()}/quote?inputMint=${input}&outputMint=${output}&amount=${amount}` +
    '&slippageBps=50&swapMode=ExactIn&onlyDirectRoutes=true&maxAccounts=24';
  try {
    const response = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(6_000) });
    if (!response.ok) return null;
    const body: any = await response.json();
    if (!/^[0-9]+$/.test(String(body?.outAmount ?? ''))) return null;
    const out = BigInt(body.outAmount);
    if (out <= 0n) return null;
    const route = (body.routePlan ?? []).map((step: any) => String(step?.swapInfo?.label ?? 'pool'));
    const impact = Number(body.priceImpactPct);
    return { out, route, impact: Number.isFinite(impact) ? impact * 100 : null };
  } catch {
    return null;
  }
}

/** The quote for swapping `amount` in, on the real token's mainnet market. */
export async function quote(mint: string, side: Side, amount: bigint, skewBps = 0): Promise<Quote> {
  const data = await loadToken(mint);
  const price = poolPrice(data);
  if (!price) throw new HttpError(404, 'this token has no SOL pool with a price, so there is nothing to quote');

  const live = await jupiter(mint, side, amount);
  let out: bigint;
  if (live) {
    out = live.out;
  } else {
    // CoinGecko's pool price, as the same fraction the attestation carries.
    const { num, den } = priceFraction(price.priceSol, price.decimals);
    out = side === 'buy' ? (amount * den) / num : (amount * num) / den;
  }
  out = applySkew(out, skewBps);
  if (out <= 0n) throw new HttpError(400, 'the amount is too small to swap');

  const [sol, tokens] = side === 'buy' ? [amount, out] : [out, amount];
  return {
    side,
    mint,
    inAmount: amount.toString(),
    outAmount: out.toString(),
    priceNum: sol.toString(),
    priceDen: tokens.toString(),
    priceSol: Number(sol) / 1e9 / (Number(tokens) / 10 ** price.decimals),
    decimals: price.decimals,
    source: live ? 'jupiter' : 'coingecko',
    route: live?.route ?? [],
    priceImpactPct: live?.impact ?? null,
    skewBps,
    ...(live ? {} : { attribution: ATTRIBUTION }),
  };
}
