import type { ReportFacts } from '@/features/guard/data-access/report-types'
import type { Rules } from '@/features/guard/data-access/rules'
import { formatDuration, formatPercent, formatSol } from '@/features/guard/util/format'

export type RuleStatus = 'pass' | 'fail' | 'unknown' | 'later'

export interface RuleResult {
  id: 'mint_authority' | 'freeze_authority' | 'extensions' | 'liquidity' | 'top10' | 'pool_age' | 'price_gap'
  title: string
  status: RuleStatus
  /** The reason, with the real figure and the user's limit. */
  text: string
  /**
   * chain: the guard program reads it from the chain inside the transaction.
   * coingecko: the guard program checks it from the signed CoinGecko snapshot.
   */
  checkedFrom: 'chain' | 'coingecko'
  /** The program error a guarded buy would stop with. */
  error: string
}

export interface Evaluation {
  rules: RuleResult[]
  /** block: at least one rule fails. unsure: none fails but something is unknown. pass: all known rules pass. */
  verdict: 'pass' | 'unsure' | 'block'
  failed: number
  unknown: number
}

const UNREAD = 'Could not be read right now. The guard still checks it on-chain when you buy.'

/**
 * Compares what is known about a token with the user's rules: the same comparisons the
 * guard program makes on-chain. `now` is in milliseconds.
 */
export function evaluateRules(facts: ReportFacts, rules: Rules, now = Date.now()): Evaluation {
  const results: RuleResult[] = []
  const yesNo = (active: boolean | null): RuleStatus => (active === null ? 'unknown' : active ? 'fail' : 'pass')

  results.push({
    checkedFrom: 'chain',
    error: 'MintAuthorityActive',
    id: 'mint_authority',
    status: yesNo(facts.mintAuthorityActive),
    text:
      facts.mintAuthorityActive === null
        ? UNREAD
        : facts.mintAuthorityActive
          ? 'Someone can still create unlimited new tokens and sell them to you.'
          : 'Nobody can create more of this token.',
    title: 'Mint authority',
  })
  results.push({
    checkedFrom: 'chain',
    error: 'FreezeAuthorityActive',
    id: 'freeze_authority',
    status: yesNo(facts.freezeAuthorityActive),
    text:
      facts.freezeAuthorityActive === null
        ? UNREAD
        : facts.freezeAuthorityActive
          ? 'Someone can freeze your tokens so that you cannot sell.'
          : 'Nobody can freeze your tokens.',
    title: 'Freeze authority',
  })
  results.push({
    checkedFrom: 'chain',
    error: 'TransferHookExtension',
    id: 'extensions',
    status: facts.blockedExtensions === null ? 'unknown' : facts.blockedExtensions.length ? 'fail' : 'pass',
    text:
      facts.blockedExtensions === null
        ? UNREAD
        : facts.blockedExtensions.length
          ? `Has ${facts.blockedExtensions.join(', ').toLowerCase()}: the creator can block, tax or take your tokens.`
          : facts.tokenProgram === 'token-2022'
            ? 'A Token-2022 token with no extension that can block, tax or take your tokens.'
            : 'A standard token with no extensions.',
    title: 'Token-2022 extensions',
  })

  const liquidity = facts.liquiditySol
  results.push({
    checkedFrom: 'chain',
    error: 'LiquidityTooLow',
    id: 'liquidity',
    status: liquidity === null ? 'unknown' : liquidity >= rules.minLiquiditySol ? 'pass' : 'fail',
    text:
      liquidity === null
        ? 'No SOL pool was found for this token.'
        : liquidity >= rules.minLiquiditySol
          ? `About ${formatSol(liquidity)} in the pool. Your minimum is ${formatSol(rules.minLiquiditySol)}.`
          : `Only about ${formatSol(liquidity)} in the pool, below your minimum of ${formatSol(rules.minLiquiditySol)}.`,
    title: 'Liquidity',
  })

  const top10 = facts.top10Pct
  results.push({
    checkedFrom: 'coingecko',
    error: 'HolderConcentrationTooHigh',
    id: 'top10',
    // Unknown holder data is sent to the program as 100%, so it fails any limit below that.
    status:
      top10 === null ? (rules.maxTop10Pct >= 100 ? 'pass' : 'fail') : top10 <= rules.maxTop10Pct ? 'pass' : 'fail',
    text:
      top10 === null
        ? `CoinGecko has no holder data yet. Unknown counts as 100%, above your limit of ${formatPercent(rules.maxTop10Pct)}.`
        : top10 <= rules.maxTop10Pct
          ? `The 10 largest wallets hold ${formatPercent(top10)}. Your limit is ${formatPercent(rules.maxTop10Pct)}.`
          : `The 10 largest wallets hold ${formatPercent(top10)}, above your limit of ${formatPercent(rules.maxTop10Pct)}.`,
    title: 'Top-10 holders',
  })

  const age = facts.poolCreatedAt ? Math.max(0, Math.floor(now / 1000) - facts.poolCreatedAt) : null
  results.push({
    checkedFrom: 'coingecko',
    error: 'PoolTooYoung',
    id: 'pool_age',
    // An unknown age never satisfies an age rule.
    status: age === null ? (rules.minPoolAgeSecs > 0 ? 'fail' : 'pass') : age >= rules.minPoolAgeSecs ? 'pass' : 'fail',
    text:
      age === null
        ? `The pool's age is unknown, which cannot satisfy your minimum of ${formatDuration(rules.minPoolAgeSecs)}.`
        : age >= rules.minPoolAgeSecs
          ? `The pool is ${formatDuration(age)} old. Your minimum is ${formatDuration(rules.minPoolAgeSecs)}.`
          : `The pool is only ${formatDuration(age)} old, younger than your minimum of ${formatDuration(rules.minPoolAgeSecs)}.`,
    title: 'Pool age',
  })

  results.push({
    checkedFrom: 'chain',
    error: 'PriceGapTooWide',
    id: 'price_gap',
    status: 'later',
    text: `Checked when you buy: the price you really get must be within ${formatPercent(rules.maxPriceGapPct)} of CoinGecko's price, or the whole transaction is undone.`,
    title: 'Price gap',
  })

  const failed = results.filter((rule) => rule.status === 'fail').length
  const unknown = results.filter((rule) => rule.status === 'unknown').length
  return { failed, rules: results, unknown, verdict: failed ? 'block' : unknown ? 'unsure' : 'pass' }
}
