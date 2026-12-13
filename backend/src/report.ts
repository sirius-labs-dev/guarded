// The plain-language risk report. Every figure comes from CoinGecko and says which
// endpoint it came from and whether the on-chain guard enforces it.

import { ATTRIBUTION } from './config.js';
import type { MintFacts } from './mint.js';
import type { Candle, TokenData } from './token.js';

export type Status = 'ok' | 'warn' | 'danger' | 'unknown';

export type Check = {
  id: string;
  title: string;
  status: Status;
  /** One sentence a non-technical user can read. */
  text: string;
  /** The raw figure, when there is one. */
  value: number | string | null;
  /** The CoinGecko endpoint the figure came from. */
  source: string;
  /**
   * live: the guard program reads it from the chain inside the transaction.
   * attested: the guard program checks it from the signed CoinGecko snapshot.
   * info: shown only.
   */
  enforced: 'live' | 'attested' | 'info';
  /** True when the value was also read from the token's mint account on-chain. */
  onChain?: boolean;
};

const INFO = 'GET /onchain/networks/solana/tokens/{address}/info';
const POOL = 'GET /onchain/networks/solana/pools/{address}';
const OHLCV = 'GET /onchain/networks/solana/pools/{address}/ohlcv/hour';
const CHAIN = 'Solana RPC getAccountInfo (the token mint account)';

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const usd = (v: number) => '$' + Math.round(v).toLocaleString('en-US');
const pct = (v: number) => (Math.round(v * 10) / 10).toString() + '%';

const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

function age(seconds: number): string {
  if (seconds < 3600) return count(Math.max(1, Math.round(seconds / 60)), 'minute');
  if (seconds < 2 * 86_400) return count(Math.round(seconds / 3600), 'hour');
  return count(Math.round(seconds / 86_400), 'day');
}

/** `chain` is what the mint account says, when it could be read; it wins over CoinGecko's field. */
function authority(id: string, title: string, coingecko: unknown, chain: boolean | undefined, safe: string, unsafe: string): Check {
  const value = chain !== undefined ? (chain ? 'yes' : 'no') : coingecko === 'no' || coingecko === 'yes' ? coingecko : null;
  return {
    id,
    title,
    status: value === 'no' ? 'ok' : value === 'yes' ? 'danger' : 'unknown',
    text: value === 'no' ? safe : value === 'yes' ? unsafe : 'CoinGecko does not report this. The guard still checks it on-chain.',
    value,
    source: chain !== undefined ? `${INFO}, confirmed by ${CHAIN}` : INFO,
    enforced: 'live',
    onChain: chain !== undefined,
  };
}

function extensions(mint: MintFacts | null | undefined): Check {
  const base = { id: 'token_extensions', title: 'Token-2022 extensions', source: CHAIN, enforced: 'live' as const, onChain: !!mint };
  if (!mint) return { ...base, status: 'unknown', text: 'The token program could not be read. The guard still checks it on-chain.', value: null };
  if (mint.program === 'spl-token') {
    return { ...base, status: 'ok', text: 'A standard SPL token. It has no extensions that could block, tax or seize your tokens.', value: 'none' };
  }
  const blocked = mint.extensions.filter((e) => e.blocked);
  if (blocked.length) {
    return {
      ...base,
      status: 'danger',
      text: `Token-2022 with ${blocked.map((e) => `${e.name.toLowerCase()} (${e.blocked!.reason})`).join('; ')}.`,
      value: blocked.map((e) => e.name).join(', '),
    };
  }
  const names = mint.extensions.map((e) => e.name.toLowerCase());
  return {
    ...base,
    status: 'ok',
    text: names.length
      ? `Token-2022 with ${names.join(', ')}. None of these can block, tax or seize your tokens.`
      : 'Token-2022 without extensions.',
    value: names.length ? mint.extensions.map((e) => e.name).join(', ') : 'none',
  };
}

export type ReportExtras = {
  /** The mint account as read from the chain; null or missing when it could not be read. */
  mint?: MintFacts | null;
  /** Hourly closes, oldest first. */
  chart?: Candle[];
  now?: number;
};

export function buildReport(data: TokenData, extras: ReportExtras = {}) {
  const now = extras.now ?? Date.now();
  const mint = extras.mint;
  const t = data.info.json.data.attributes;
  const p = data.pool?.json.data.attributes ?? null;
  const checks: Check[] = [];

  checks.push(
    authority('mint_authority', 'New tokens', t.mint_authority, mint?.mintAuthorityActive, 'Nobody can create more of this token.', 'Someone can still create unlimited new tokens.'),
    authority('freeze_authority', 'Freezing', t.freeze_authority, mint?.freezeAuthorityActive, 'Nobody can freeze your tokens.', 'Someone can freeze your tokens so you cannot sell.'),
    extensions(mint),
  );

  const top10 = num(t.holders?.distribution_percentage?.top_10);
  checks.push({
    id: 'top10_holders',
    title: 'Big holders',
    status: top10 === null ? 'unknown' : top10 > 50 ? 'danger' : top10 > 30 ? 'warn' : 'ok',
    text: top10 === null ? 'CoinGecko has no holder data for this token yet.' : `The 10 largest wallets hold ${pct(top10)} of the supply.`,
    value: top10,
    source: INFO,
    enforced: 'attested',
  });

  const createdAt = p?.pool_created_at ? Math.floor(Date.parse(p.pool_created_at) / 1000) : null;
  const ageSeconds = createdAt ? Math.max(0, Math.floor(now / 1000) - createdAt) : null;
  checks.push({
    id: 'pool_age',
    title: 'Pool age',
    status: ageSeconds === null ? 'unknown' : ageSeconds < 86_400 ? 'danger' : ageSeconds < 7 * 86_400 ? 'warn' : 'ok',
    text: ageSeconds === null ? 'The age of the trading pool is unknown.' : `The trading pool is ${age(ageSeconds)} old.`,
    value: ageSeconds,
    source: POOL,
    enforced: 'attested',
  });

  const reserve = num(p?.reserve_in_usd);
  // The SOL side of the pool: half of the reserve for a balanced pool. The guard measures
  // the real amount in the pool's SOL vault; this figure is what the user is shown first.
  const solUsd = p ? num(data.side === 'base' ? p.quote_token_price_usd : p.base_token_price_usd) : null;
  const reserveSol = reserve !== null && solUsd ? reserve / 2 / solUsd : null;
  checks.push({
    id: 'liquidity',
    title: 'Liquidity',
    status: reserve === null ? 'unknown' : reserve < 10_000 ? 'danger' : reserve < 50_000 ? 'warn' : 'ok',
    text:
      reserve === null
        ? 'No SOL pool was found for this token.'
        : `${usd(reserve)} of liquidity sits in the pool${reserveSol ? `, about ${Math.round(reserveSol).toLocaleString('en-US')} SOL on the SOL side` : ''}.`,
    value: reserve,
    source: POOL,
    enforced: 'live',
  });

  const h1 = p?.transactions?.h1;
  const trades = h1 ? Number(h1.buys) + Number(h1.sells) : 0;
  const sellShare = trades >= 10 ? (Number(h1.sells) / trades) * 100 : null;
  checks.push({
    id: 'sell_pressure',
    title: 'Selling pressure',
    status: sellShare === null ? 'unknown' : sellShare >= 80 ? 'danger' : sellShare >= 65 ? 'warn' : 'ok',
    text: sellShare === null ? 'Too few trades in the last hour to judge.' : `${pct(sellShare)} of the trades in the last hour were sells.`,
    value: sellShare === null ? null : Math.round(sellShare * 10) / 10,
    source: POOL,
    enforced: 'info',
  });

  const gt = num(t.gt_score);
  checks.push({
    id: 'gt_score',
    title: 'GeckoTerminal score',
    status: gt === null ? 'unknown' : gt < 40 ? 'danger' : gt < 70 ? 'warn' : 'ok',
    text: gt === null ? 'No GeckoTerminal score yet.' : `GeckoTerminal scores this token ${Math.round(gt)} out of 100.`,
    value: gt === null ? null : Math.round(gt),
    source: INFO,
    enforced: 'info',
  });

  const locked = num(p?.locked_liquidity_percentage);
  if (locked !== null) {
    checks.push({
      id: 'locked_liquidity',
      title: 'Locked liquidity',
      status: locked < 50 ? 'warn' : 'ok',
      text: `${pct(locked)} of the pool's liquidity is locked.`,
      value: locked,
      source: POOL,
      enforced: 'info',
    });
  }

  const dev = num(t.developer_holding_percentage);
  if (dev !== null) {
    checks.push({
      id: 'developer_holding',
      title: 'Creator holdings',
      status: dev >= 30 ? 'danger' : dev >= 10 ? 'warn' : 'ok',
      text: `The creator's wallet holds ${pct(dev)} of the supply.`,
      value: dev,
      source: INFO,
      enforced: 'info',
    });
  }

  const onCurve = t.launchpad_details?.completed === false;
  if (onCurve) {
    checks.push({
      id: 'bonding_curve',
      title: 'Launchpad',
      status: 'warn',
      text: 'This token is still on its launchpad bonding curve. A guarded buy becomes possible once it moves to a pool.',
      value: num(t.launchpad_details?.graduation_percentage),
      source: INFO,
      enforced: 'info',
    });
  }

  const chart = extras.chart ?? [];
  const enforced = checks.filter((c) => c.enforced !== 'info');
  const verdict = enforced.some((c) => c.status === 'danger')
    ? 'danger'
    : checks.some((c) => c.status === 'warn' || c.status === 'danger') || enforced.some((c) => c.status === 'unknown')
      ? 'caution'
      : 'ok';

  const window = (w: any) => (w ? { buys: Number(w.buys), sells: Number(w.sells), buyers: Number(w.buyers), sellers: Number(w.sellers) } : null);
  const priceSol = p ? num(data.side === 'base' ? p.base_token_price_native_currency : p.quote_token_price_native_currency) : null;
  const priceUsd = p ? num(data.side === 'base' ? p.base_token_price_usd : p.quote_token_price_usd) : null;

  return {
    mint: data.mint,
    /** True when the address that was asked for is a pool and this is the token it trades. */
    resolvedFromPool: data.resolvedFromPool,
    name: t.name ?? null,
    symbol: t.symbol ?? null,
    decimals: num(t.decimals),
    imageUrl: typeof t.image_url === 'string' && t.image_url.startsWith('http') ? t.image_url : null,
    coingeckoCoinId: t.coingecko_coin_id ?? null,
    verdict,
    /** False when there is no SOL pool the guard can measure. */
    guardable: !!p && !onCurve,
    checks,
    /** The figures the user's own rules are compared with. null means unknown. */
    facts: {
      mintAuthorityActive: checks[0].value === null ? null : checks[0].value === 'yes',
      freezeAuthorityActive: checks[1].value === null ? null : checks[1].value === 'yes',
      blockedExtensions: mint ? mint.extensions.filter((e) => e.blocked).map((e) => e.name) : null,
      tokenProgram: mint?.program ?? null,
      top10Pct: top10,
      poolCreatedAt: createdAt,
      liquiditySol: reserveSol,
      priceSol,
    },
    chart: {
      /** [unix seconds, closing price in USD], hourly, oldest first. */
      points: chart.map((c) => [c.t, c.close] as [number, number]),
      changePct: chart.length > 1 ? Math.round((chart[chart.length - 1].close / chart[0].close - 1) * 1000) / 10 : null,
      source: OHLCV,
    },
    price: { sol: priceSol, usd: priceUsd, change: p?.price_change_percentage ?? null },
    pool: p
      ? {
          address: data.poolAddress,
          name: p.name ?? null,
          dex: data.pool!.json.data.relationships?.dex?.data?.id ?? null,
          createdAt,
          reserveUsd: reserve,
          reserveSol,
          lockedLiquidityPct: locked,
          volumeUsd: { h1: num(p.volume_usd?.h1), h24: num(p.volume_usd?.h24) },
          transactions: { m5: window(p.transactions?.m5), h1: window(p.transactions?.h1), h24: window(p.transactions?.h24) },
        }
      : null,
    holders: t.holders ? { count: num(t.holders.count), top10Pct: top10, updatedAt: t.holders.last_updated ?? null } : null,
    gtScore: gt,
    attribution: ATTRIBUTION,
    fetchedAt: new Date(now).toISOString(),
  };
}

export type Report = ReturnType<typeof buildReport>;
