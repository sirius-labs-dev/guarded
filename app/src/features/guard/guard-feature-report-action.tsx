import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { Text, View } from 'react-native'

import { useGuardMode } from '@/features/guard/data-access/guard-mode'
import { fetchQuote, isReady, useScenarios } from '@/features/guard/data-access/judge'
import type { Report } from '@/features/guard/data-access/report-types'
import { useRules } from '@/features/guard/data-access/use-rules'
import { GuardUiFact } from '@/features/guard/ui/guard-ui-fact'
import type { Evaluation } from '@/features/guard/util/evaluate-rules'
import { formatPercent, formatSmall, formatUnits } from '@/features/guard/util/format'
import { priceGapFromPrices } from '@/features/guard/util/price-gap'
import { buyHref } from '@/features/guard/util/routes'

const VIEW_ONLY_SPEND = 100_000_000n // 0.1 SOL

/**
 * What you can do from a report. Judge mode: a guarded buy of the token's devnet mirror.
 * Mainnet mode: a live Jupiter quote to look at, and nothing to sign.
 */
export function GuardFeatureReportAction({ evaluation, report }: { evaluation: Evaluation; report: Report }) {
  const mode = useGuardMode()
  return mode === 'judge' ? <JudgeAction evaluation={evaluation} report={report} /> : <MainnetQuote report={report} />
}

function JudgeAction({ evaluation, report }: { evaluation: Evaluation; report: Report }) {
  const router = useRouter()
  const scenarios = useScenarios()
  const registry = isReady(scenarios.data) ? scenarios.data : undefined
  const scenario = registry?.scenarios.find((item) => item.realMint === report.mint)

  if (scenarios.isLoading) {
    return null
  }
  if (!scenario) {
    return (
      <View className="flex-row gap-2 rounded-2xl bg-neutral-100 p-4 dark:bg-neutral-900">
        <Ionicons color="#6B7280" name="information-circle" size={18} style={{ marginTop: 1 }} />
        <Text className="flex-1 text-sm leading-5 text-neutral-700 dark:text-neutral-300">
          Judge mode can buy the four prepared tokens on the first screen: each has a devnet mirror and a demo pool.
          This token has none, so there is only the report.
        </Text>
      </View>
    )
  }

  const blocked = evaluation.verdict === 'block' || scenario.expect === 'reject'
  return (
    <View className="gap-2">
      <Button onPress={() => router.push(buyHref(report.mint))} size="lg" variant={blocked ? 'danger' : 'primary'}>
        <Ionicons color="#FFFFFF" name={blocked ? 'hand-left' : 'shield-checkmark'} size={18} />
        <Button.Label>{blocked ? 'Try to buy it anyway' : 'Guarded buy'}</Button.Label>
      </Button>
      <Text className="text-center text-sm leading-5 text-neutral-500 dark:text-neutral-400">
        {blocked
          ? `${scenario.expect === 'reject' ? scenario.summary : 'Your rules say no.'} Send the buy to see it happen on-chain.`
          : `Buys the devnet mirror of ${scenario.symbol} with test funds, through the guard program.`}
      </Text>
    </View>
  )
}

function MainnetQuote({ report }: { report: Report }) {
  const quote = useQuery({
    enabled: report.guardable,
    queryFn: () => fetchQuote({ amount: VIEW_ONLY_SPEND, mint: report.mint, side: 'buy' }),
    queryKey: ['mainnet-quote', report.mint],
    refetchInterval: 15_000,
    retry: 1,
  })
  const reference = report.facts.priceSol
  const gap = quote.data && reference ? priceGapFromPrices(quote.data.priceSol, reference) : null
  const { rules } = useRules()

  return (
    <Card className="gap-3 p-5">
      <Card.Title className="text-lg font-bold">Live quote on mainnet</Card.Title>
      <Card.Description className="leading-5">
        View only. This mode never asks your wallet for a signature.
      </Card.Description>
      {quote.data ? (
        <>
          <GuardUiFact
            label="0.1 SOL buys about"
            value={`${formatUnits(quote.data.outAmount, quote.data.decimals)} ${report.symbol ?? 'tokens'}`}
          />
          <GuardUiFact label="Price in this quote" value={`${formatSmall(quote.data.priceSol)} SOL`} />
          <GuardUiFact label="CoinGecko's price" value={reference ? `${formatSmall(reference)} SOL` : '–'} />
          <GuardUiFact label="Gap" value={gap === null ? '–' : formatPercent(gap, gap < 10 ? 2 : 1)} />
          <Text className="text-xs leading-4 text-neutral-500 dark:text-neutral-400">
            {quote.data.source === 'jupiter'
              ? `Quote from Jupiter${quote.data.route.length ? ` (${quote.data.route.join(', ')})` : ''}, single pool. Price from CoinGecko.`
              : 'Jupiter gave no single-pool route, so this is CoinGecko’s pool price.'}
            {` A guarded buy is undone on-chain when this gap is over your ${formatPercent(rules.maxPriceGapPct)} limit.`}
          </Text>
        </>
      ) : (
        <Text className="text-sm text-neutral-600 dark:text-neutral-300">
          {!report.guardable
            ? 'No SOL pool to quote against.'
            : quote.isError
              ? 'No quote right now.'
              : 'Asking Jupiter…'}
        </Text>
      )}
    </Card>
  )
}
