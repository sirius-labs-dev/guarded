import Ionicons from '@expo/vector-icons/Ionicons'
import * as Linking from 'expo-linking'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { ScrollView, Text, View } from 'react-native'

import { GUARD_PROGRAM } from '@/features/guard/data-access/guard-program'
import type { TradeOutcome } from '@/features/guard/data-access/trade'
import { useOutcome } from '@/features/guard/data-access/trade-history'
import { GuardUiFact } from '@/features/guard/ui/guard-ui-fact'
import { GuardUiModeBanner } from '@/features/guard/ui/guard-ui-mode-banner'
import { explorerTxUrl, formatDuration, formatPercent, formatUnits, shortAddress } from '@/features/guard/util/format'
import { explainRejection, type Rejection } from '@/features/guard/util/guard-errors'
import { HOME_HREF, reportHref, sellHref } from '@/features/guard/util/routes'

const QUOTE_DECIMALS = 9

function amounts(outcome: TradeOutcome) {
  const [inDecimals, outDecimals] =
    outcome.side === 'buy' ? [QUOTE_DECIMALS, outcome.decimals] : [outcome.decimals, QUOTE_DECIMALS]
  const [inSymbol, outSymbol] =
    outcome.side === 'buy' ? [outcome.quoteSymbol, outcome.symbol] : [outcome.symbol, outcome.quoteSymbol]
  return {
    paid: `${formatUnits(outcome.amountIn, inDecimals)} ${inSymbol}`,
    received: `${formatUnits(outcome.amountOut, outDecimals)} ${outSymbol}`,
  }
}

const fee = (outcome: TradeOutcome) =>
  outcome.feeLamports === null ? 'the network fee' : `${formatUnits(BigInt(outcome.feeLamports), 9)} SOL`

/** What the chain did with a guarded trade. The rejected case is the point of the product. */
export function GuardFeatureResult({ signature }: { signature: string }) {
  const router = useRouter()
  const outcome = useOutcome(signature)

  if (!outcome) {
    return (
      <View className="flex-1 justify-center gap-4 bg-white p-6 dark:bg-black">
        <Text className="text-2xl font-bold text-neutral-900 dark:text-white">This result is not on this device</Text>
        <Button onPress={() => router.replace(HOME_HREF)} variant="outline">
          Back to the start
        </Button>
      </View>
    )
  }

  const openExplorer = () => void Linking.openURL(explorerTxUrl(outcome.signature))
  const poolAgeSecs = outcome.attested.poolCreatedAt
    ? Math.max(0, Math.floor(outcome.at / 1000) - outcome.attested.poolCreatedAt)
    : null
  const rejection =
    outcome.status === 'rejected' && outcome.error?.code != null
      ? explainRejection(outcome.error.code, {
          gapPct: outcome.gapPct,
          maxExitSlippagePct: outcome.limits.maxExitSlippagePct,
          maxPriceGapPct: outcome.limits.maxPriceGapPct,
          maxTop10Pct: outcome.limits.maxTop10Pct,
          minLiquiditySol: outcome.limits.minLiquiditySol,
          minPoolAgeSecs: outcome.limits.minPoolAgeSecs,
          poolAgeSecs,
          priceAbove: outcome.priceAbove,
          side: outcome.side,
          symbol: outcome.symbol,
          top10Pct: outcome.attested.top10Bps / 100,
        })
      : null

  return (
    <ScrollView className="flex-1 bg-white dark:bg-black" contentContainerClassName="gap-5 px-4 pb-10 pt-2">
      {outcome.status === 'passed' ? (
        <Passed outcome={outcome} poolAgeSecs={poolAgeSecs} />
      ) : rejection ? (
        <Rejected outcome={outcome} rejection={rejection} />
      ) : (
        <Failed outcome={outcome} />
      )}

      <Button onPress={openExplorer} size="lg">
        <Ionicons color="#FFFFFF" name="open-outline" size={18} />
        <Button.Label>
          {outcome.status === 'passed' ? 'See it on Solana Explorer' : 'See the rejection on Explorer'}
        </Button.Label>
      </Button>
      <Text className="text-center text-xs text-neutral-500 dark:text-neutral-400" selectable>
        {`Transaction ${shortAddress(outcome.signature, 8)} · devnet`}
      </Text>

      <View className="flex-row gap-3">
        <Button className="flex-1" onPress={() => router.replace(reportHref(outcome.mint))} variant="outline">
          Back to the report
        </Button>
        {outcome.status === 'passed' && outcome.side === 'buy' ? (
          <Button className="flex-1" onPress={() => router.replace(sellHref(outcome.mint))} variant="outline">
            Guarded exit
          </Button>
        ) : (
          <Button className="flex-1" onPress={() => router.replace(HOME_HREF)} variant="outline">
            Try another token
          </Button>
        )}
      </View>

      <GuardUiModeBanner />
    </ScrollView>
  )
}

function Rejected({ outcome, rejection }: { outcome: TradeOutcome; rejection: Rejection }) {
  const { paid } = amounts(outcome)
  return (
    <>
      <View accessibilityRole="summary" className="gap-4 rounded-3xl bg-red-600 p-6">
        <View className="flex-row items-center gap-3">
          <View className="h-14 w-14 items-center justify-center rounded-full bg-white/20">
            <Ionicons color="#FFFFFF" name="hand-left" size={30} />
          </View>
          <Text className="flex-1 text-sm font-bold uppercase tracking-widest text-white/90">
            {outcome.side === 'buy' ? 'The chain stopped this buy' : 'The chain stopped this sale'}
          </Text>
        </View>
        <Text className="text-3xl font-bold leading-9 text-white">{rejection.headline}</Text>
        <Text className="text-base leading-6 text-white/90">{rejection.detail}</Text>
      </View>

      <Card className="gap-3 p-5">
        <View className="flex-row items-center gap-2">
          <Ionicons color="#059669" name="wallet" size={20} />
          <Card.Title className="flex-1 text-lg font-bold">Your money did not move</Card.Title>
        </View>
        <GuardUiFact label={outcome.side === 'buy' ? 'You kept' : 'You still hold'} value={paid} />
        <GuardUiFact label="Network fee paid" value={fee(outcome)} />
        <Text className="text-sm leading-5 text-neutral-600 dark:text-neutral-300">
          The swap and the check are one transaction. When the check fails, the swap is undone with it.
        </Text>
      </Card>

      <Card className="gap-3 p-5">
        <Card.Title className="text-lg font-bold">What the program said</Card.Title>
        <GuardUiFact label="Rule" value={rejection.rule} />
        <GuardUiFact
          label="Stopped in"
          value={outcome.error?.guard === 'end' ? 'guard_end, after the swap' : 'guard_begin, before the swap'}
        />
        <GuardUiFact label="Program error" value={`${outcome.error?.name} (${outcome.error?.code})`} />
        <GuardUiFact
          label="Figure from"
          value={
            rejection.source === 'both'
              ? 'your balances on-chain, against the signed CoinGecko price'
              : rejection.source === 'CoinGecko'
                ? 'the signed CoinGecko snapshot'
                : "the token's own account, read on-chain"
          }
        />
        <GuardUiFact label="Guard program" value={shortAddress(GUARD_PROGRAM, 6)} />
      </Card>
    </>
  )
}

function Passed({ outcome, poolAgeSecs }: { outcome: TradeOutcome; poolAgeSecs: number | null }) {
  const { paid, received } = amounts(outcome)
  const checks =
    outcome.side === 'buy'
      ? [
          'No live mint or freeze authority, no restricting extension (read on-chain)',
          `Pool liquidity at least ${outcome.limits.minLiquiditySol} SOL (read on-chain)`,
          `Top-10 holders ${formatPercent(outcome.attested.top10Bps / 100)}, limit ${formatPercent(outcome.limits.maxTop10Pct)} (CoinGecko)`,
          poolAgeSecs === null
            ? 'Pool age'
            : `Pool ${formatDuration(poolAgeSecs)} old, minimum ${formatDuration(outcome.limits.minPoolAgeSecs)} (CoinGecko)`,
          `Price ${formatPercent(outcome.gapPct, 2)} from CoinGecko's, limit ${formatPercent(outcome.limits.maxPriceGapPct)} (measured after the swap)`,
        ]
      : [
          'The CoinGecko snapshot was signed by the key your rules trust',
          `Sale price ${formatPercent(outcome.gapPct, 2)} from CoinGecko's, floor ${formatPercent(outcome.limits.maxExitSlippagePct)} below it (measured after the swap)`,
        ]
  return (
    <>
      <View accessibilityRole="summary" className="gap-4 rounded-3xl bg-emerald-600 p-6">
        <View className="flex-row items-center gap-3">
          <View className="h-14 w-14 items-center justify-center rounded-full bg-white/20">
            <Ionicons color="#FFFFFF" name="shield-checkmark" size={30} />
          </View>
          <Text className="flex-1 text-sm font-bold uppercase tracking-widest text-white/90">
            {outcome.side === 'buy' ? 'Bought, and checked on-chain' : 'Sold, and checked on-chain'}
          </Text>
        </View>
        <Text className="text-3xl font-bold leading-9 text-white">{`You got ${received}`}</Text>
        <Text className="text-base leading-6 text-white/90">{`For ${paid}. Every rule held inside the transaction itself.`}</Text>
      </View>

      <Card className="gap-3 p-5">
        <Card.Title className="text-lg font-bold">What the guard program checked</Card.Title>
        {checks.map((check) => (
          <View className="flex-row gap-3" key={check}>
            <Ionicons color="#059669" name="checkmark-circle" size={18} style={{ marginTop: 1 }} />
            <Text className="flex-1 text-sm leading-5 text-neutral-800 dark:text-neutral-100">{check}</Text>
          </View>
        ))}
        <GuardUiFact label="Network fee" value={fee(outcome)} />
      </Card>
    </>
  )
}

function Failed({ outcome }: { outcome: TradeOutcome }) {
  return (
    <>
      <View accessibilityRole="summary" className="gap-3 rounded-3xl bg-amber-600 p-6">
        <View className="flex-row items-center gap-3">
          <Ionicons color="#FFFFFF" name="alert-circle" size={32} />
          <Text className="flex-1 text-2xl font-bold leading-7 text-white">The transaction failed</Text>
        </View>
        <Text className="text-base leading-6 text-white/90">
          It failed outside the guard&apos;s rules, and the chain undid all of it. Only the network fee was paid.
        </Text>
      </View>
      <Card className="gap-3 p-5">
        <GuardUiFact label="Failed in" value={outcome.error?.step ?? 'the transaction'} />
        <GuardUiFact label="Error" value={outcome.error?.name ?? 'unknown'} />
        <GuardUiFact label="Network fee paid" value={fee(outcome)} />
      </Card>
    </>
  )
}
