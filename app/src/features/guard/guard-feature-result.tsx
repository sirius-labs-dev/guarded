import Ionicons from '@expo/vector-icons/Ionicons'
import * as Linking from 'expo-linking'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import Animated, { FadeIn } from 'react-native-reanimated'

import { GUARD_PROGRAM } from '@/features/guard/data-access/guard-program'
import type { TradeOutcome } from '@/features/guard/data-access/trade'
import { useOutcome } from '@/features/guard/data-access/trade-history'
import { GuardUiFact } from '@/features/guard/ui/guard-ui-fact'
import { GuardUiModeBanner } from '@/features/guard/ui/guard-ui-mode-banner'
import { GuardUiSeal, SEAL_LANDS_MS } from '@/features/guard/ui/guard-ui-seal'
import { type FigureSource, GuardUiSource } from '@/features/guard/ui/guard-ui-source'
import { explorerTxUrl, formatDuration, formatPercent, formatUnits, shortAddress } from '@/features/guard/util/format'
import { explainRejection, type Rejection } from '@/features/guard/util/guard-errors'
import { HOME_HREF, reportHref, sellHref } from '@/features/guard/util/routes'
import { ShellUiButton } from '@/features/shell/ui/shell-ui-button'
import { ShellUiSection } from '@/features/shell/ui/shell-ui-section'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'
import { hapticPassed, hapticRefused } from '@/features/shell/util/haptics'
import { palette } from '@/features/shell/util/palette'

const QUOTE_DECIMALS = 9
// A result is new for this long after the chain answered. Opened later, it is a record,
// and a record is not felt again.
const NEW_FOR_MS = 20_000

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
      <View className="flex-1 justify-center gap-5 bg-background p-5">
        <ShellUiText variant="verdict">This result is not on this device</ShellUiText>
        <ShellUiButton label="Back to the start" onPress={() => router.replace(HOME_HREF)} />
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
    <ScrollView className="flex-1 bg-background" contentContainerClassName="gap-6 px-5 pb-10 pt-3">
      {outcome.status === 'passed' ? (
        <Passed outcome={outcome} poolAgeSecs={poolAgeSecs} />
      ) : rejection ? (
        <Rejected outcome={outcome} rejection={rejection} />
      ) : (
        <Failed outcome={outcome} />
      )}

      <View className="gap-3">
        <ShellUiButton
          icon="open-outline"
          label={rejection ? 'See the rejection on Explorer' : 'See it on Solana Explorer'}
          onPress={openExplorer}
          variant="primary"
        />
        <ShellUiText className="text-center" selectable tone="faint" variant="data">
          {`Transaction ${shortAddress(outcome.signature, 8)} · devnet`}
        </ShellUiText>
      </View>

      <View className="flex-row gap-3">
        <ShellUiButton grow label="Back to the report" onPress={() => router.replace(reportHref(outcome.mint))} />
        {outcome.status === 'passed' && outcome.side === 'buy' ? (
          <ShellUiButton grow label="Guarded exit" onPress={() => router.replace(sellHref(outcome.mint))} />
        ) : (
          <ShellUiButton grow label="Try another token" onPress={() => router.replace(HOME_HREF)} />
        )}
      </View>

      <GuardUiModeBanner />
    </ScrollView>
  )
}

function Rejected({ outcome, rejection }: { outcome: TradeOutcome; rejection: Rejection }) {
  const { paid } = amounts(outcome)
  // The refusal is felt once, when the chain's answer arrives; not when the record is opened again.
  const [isNew] = useState(() => Date.now() - outcome.at < NEW_FOR_MS)

  return (
    <>
      <View accessibilityRole="summary" className="gap-5 pt-3">
        <GuardUiSeal kind="refused" onLanded={isNew ? hapticRefused : undefined} />
        {/* The words follow the seal: first the mark, then what it means. */}
        <Animated.View entering={FadeIn.delay(SEAL_LANDS_MS - 80).duration(320)} style={{ gap: 12 }}>
          <ShellUiText tone="danger" variant="label">
            {outcome.side === 'buy' ? 'The chain stopped this buy' : 'The chain stopped this sale'}
          </ShellUiText>
          <ShellUiText variant="verdict">{rejection.headline}</ShellUiText>
          <ShellUiText tone="muted">{rejection.detail}</ShellUiText>
        </Animated.View>
      </View>

      <Animated.View entering={FadeIn.delay(SEAL_LANDS_MS + 60).duration(320)} style={{ gap: 24 }}>
        <ShellUiSection>
          <View className="flex-row items-center gap-2.5">
            <View className="h-2 w-2 rounded-full bg-success" />
            <ShellUiText className="flex-1" variant="title">
              Your money did not move
            </ShellUiText>
          </View>
          <GuardUiFact label={outcome.side === 'buy' ? 'You kept' : 'You still hold'} tone="success" value={paid} />
          <GuardUiFact label="Network fee paid" value={fee(outcome)} />
          <ShellUiText variant="small">
            The swap and the check are one transaction. When the check fails, the swap is undone with it.
          </ShellUiText>
        </ShellUiSection>

        <ShellUiSection label="What the program said">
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
        </ShellUiSection>
      </Animated.View>
    </>
  )
}

function Passed({ outcome, poolAgeSecs }: { outcome: TradeOutcome; poolAgeSecs: number | null }) {
  const { paid, received } = amounts(outcome)
  const [isNew] = useState(() => Date.now() - outcome.at < NEW_FOR_MS)
  const checks: { from: FigureSource; text: string }[] =
    outcome.side === 'buy'
      ? [
          { from: 'chain', text: 'No live mint or freeze authority, no restricting extension' },
          { from: 'chain', text: `Pool liquidity at least ${outcome.limits.minLiquiditySol} SOL` },
          {
            from: 'coingecko',
            text: `Top-10 holders ${formatPercent(outcome.attested.top10Bps / 100)}, limit ${formatPercent(outcome.limits.maxTop10Pct)}`,
          },
          {
            from: 'coingecko',
            text:
              poolAgeSecs === null
                ? 'Pool age'
                : `Pool ${formatDuration(poolAgeSecs)} old, minimum ${formatDuration(outcome.limits.minPoolAgeSecs)}`,
          },
          {
            from: 'measured',
            text: `Price ${formatPercent(outcome.gapPct, 2)} from CoinGecko's, limit ${formatPercent(outcome.limits.maxPriceGapPct)}`,
          },
        ]
      : [
          { from: 'chain', text: 'The CoinGecko snapshot was signed by the key your rules trust' },
          {
            from: 'measured',
            text: `Sale price ${formatPercent(outcome.gapPct, 2)} from CoinGecko's, floor ${formatPercent(outcome.limits.maxExitSlippagePct)} below it`,
          },
        ]

  return (
    <>
      <View accessibilityRole="summary" className="gap-5 pt-3">
        <GuardUiSeal kind="passed" onLanded={isNew ? hapticPassed : undefined} />
        <Animated.View entering={FadeIn.delay(SEAL_LANDS_MS - 80).duration(320)} style={{ gap: 12 }}>
          <ShellUiText tone="success" variant="label">
            {outcome.side === 'buy' ? 'Bought, and checked on-chain' : 'Sold, and checked on-chain'}
          </ShellUiText>
          <ShellUiText selectable variant="verdict">{`You got ${received}`}</ShellUiText>
          <ShellUiText tone="muted">{`For ${paid}. Every rule held inside the transaction itself.`}</ShellUiText>
        </Animated.View>
      </View>

      <Animated.View entering={FadeIn.delay(SEAL_LANDS_MS + 60).duration(320)} style={{ gap: 24 }}>
        <ShellUiSection label="What the guard program checked">
          {checks.map((check) => (
            <View className="flex-row gap-3" key={check.text}>
              <Ionicons color={palette.success} name="checkmark" size={18} style={{ marginTop: 1 }} />
              <View className="flex-1 gap-1.5">
                <ShellUiText tone="foreground" variant="small">
                  {check.text}
                </ShellUiText>
                <GuardUiSource from={check.from} />
              </View>
            </View>
          ))}
        </ShellUiSection>

        <ShellUiSection label="The trade">
          <GuardUiFact label="You paid" value={paid} />
          <GuardUiFact label="You got" tone="success" value={received} />
          <GuardUiFact label="Network fee" value={fee(outcome)} />
        </ShellUiSection>
      </Animated.View>
    </>
  )
}

/** Not a decision of the guard, so it carries no seal: the transaction broke somewhere else. */
function Failed({ outcome }: { outcome: TradeOutcome }) {
  return (
    <>
      <View accessibilityRole="summary" className="gap-3 pt-3">
        <Ionicons color={palette.warning} name="alert-circle-outline" size={40} />
        <ShellUiText tone="warning" variant="label">
          {outcome.side === 'buy' ? 'Nothing was bought' : 'Nothing was sold'}
        </ShellUiText>
        <ShellUiText variant="verdict">The transaction failed</ShellUiText>
        <ShellUiText tone="muted">
          It failed outside the guard&apos;s rules, and the chain undid all of it. Only the network fee was paid.
        </ShellUiText>
      </View>

      <ShellUiSection label="What happened">
        <GuardUiFact label="Failed in" value={outcome.error?.step ?? 'the transaction'} />
        <GuardUiFact label="Error" value={outcome.error?.name ?? 'unknown'} />
        <GuardUiFact label="Network fee paid" value={fee(outcome)} />
      </ShellUiSection>
    </>
  )
}
