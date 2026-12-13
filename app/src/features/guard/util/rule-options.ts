// The choices the Rules screen offers for each limit.

import type { Rules } from '@/features/guard/data-access/rules'
import { formatDuration, formatPercent } from '@/features/guard/util/format'

export interface RuleField {
  key: keyof Rules
  title: string
  /** What the limit protects against, in one sentence. */
  help: string
  /** Where the guard program gets the figure it compares with the limit. */
  source: string
  presets: number[]
  label: (value: number) => string
}

const HOUR = 3_600
const DAY = 86_400

export const RULE_FIELDS: RuleField[] = [
  {
    help: 'A thin pool is easy to drain, and hard to sell back into.',
    key: 'minLiquiditySol',
    label: (value) => `${value.toLocaleString('en-US')} SOL`,
    presets: [10, 50, 200, 1000],
    source: 'Read from the pool on-chain, inside the transaction',
    title: 'Pool holds at least',
  },
  {
    help: 'Most rugs happen in the first hours of a pool.',
    key: 'minPoolAgeSecs',
    label: (value) => formatDuration(value),
    presets: [HOUR, DAY, 3 * DAY, 7 * DAY, 30 * DAY],
    source: 'From the signed CoinGecko snapshot',
    title: 'Pool is at least this old',
  },
  {
    help: 'When a few wallets hold most of a token, they set the price.',
    key: 'maxTop10Pct',
    label: (value) => formatPercent(value),
    presets: [30, 50, 70, 90],
    source: 'From the signed CoinGecko snapshot',
    title: 'Ten largest wallets hold at most',
  },
  {
    help: 'How far the price you actually get may be from CoinGecko’s. Past it, the buy is undone.',
    key: 'maxPriceGapPct',
    label: (value) => formatPercent(value),
    presets: [1, 3, 5, 10],
    source: 'Your balances on-chain after the swap, against the signed CoinGecko price',
    title: 'Buy price within',
  },
  {
    help: 'A guarded exit sells, but not at any price: this is how far below CoinGecko’s price it may go.',
    key: 'maxExitSlippagePct',
    label: (value) => formatPercent(value),
    presets: [5, 15, 30, 50],
    source: 'Your balances on-chain after the swap, against the signed CoinGecko price',
    title: 'Exit no lower than this below the price',
  },
]

/** The presets, plus the current value when it is not one of them. */
export function optionsFor(field: RuleField, current: number): number[] {
  return field.presets.includes(current) ? field.presets : [...field.presets, current].sort((a, b) => a - b)
}

export function sameRules(a: Rules, b: Rules): boolean {
  return RULE_FIELDS.every((field) => a[field.key] === b[field.key])
}
