import Ionicons from '@expo/vector-icons/Ionicons'
import * as Clipboard from 'expo-clipboard'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { useToast } from 'heroui-native/toast'
import { useEffect, useMemo } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'

import { unwatchToken, useWatched, watchToken } from '@/features/guard/data-access/alarms'
import { BackendError } from '@/features/guard/data-access/backend'
import { askForNotifications } from '@/features/guard/data-access/notify'
import { rememberToken } from '@/features/guard/data-access/recent-tokens'
import type { CheckStatus, Report, ReportCheck } from '@/features/guard/data-access/report-types'
import { useReport } from '@/features/guard/data-access/use-report'
import { useRules } from '@/features/guard/data-access/use-rules'
import { GuardFeatureReportAction } from '@/features/guard/guard-feature-report-action'
import { GuardUiAttribution } from '@/features/guard/ui/guard-ui-attribution'
import { GuardUiFact } from '@/features/guard/ui/guard-ui-fact'
import { GuardUiModeBanner } from '@/features/guard/ui/guard-ui-mode-banner'
import { GuardUiRuleRow } from '@/features/guard/ui/guard-ui-rule-row'
import { GuardUiSparkline } from '@/features/guard/ui/guard-ui-sparkline'
import { GuardUiTokenAvatar } from '@/features/guard/ui/guard-ui-token-avatar'
import { GuardUiVerdictBanner } from '@/features/guard/ui/guard-ui-verdict-banner'
import { evaluateRules } from '@/features/guard/util/evaluate-rules'
import { formatSmall, formatSol, formatUsd, shortAddress } from '@/features/guard/util/format'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { useSeeker } from '@/features/wallet/data-access/use-seeker'
import { ALARM_SLOTS, hasFreeAlarmSlot } from '@/features/wallet/util/seeker'

/** The risk report: the answer first, then each rule with its reason, then the data behind it. */
export function GuardFeatureReport({ address }: { address: string }) {
  const { tintColor } = useTheme()
  const report = useReport(address)
  const data = report.data

  useEffect(() => {
    if (data) {
      rememberToken({ imageUrl: data.imageUrl, mint: data.mint, name: data.name, symbol: data.symbol })
    }
  }, [data])

  if (!data) {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-white p-6 dark:bg-black">
        {report.isError ? (
          <ReportProblem error={report.error} onRetry={() => void report.refetch()} />
        ) : (
          <>
            <ActivityIndicator color={tintColor} size="large" />
            <Text className="text-base text-neutral-600 dark:text-neutral-300">Reading CoinGecko and the chain…</Text>
          </>
        )}
      </View>
    )
  }

  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-black"
      contentContainerClassName="gap-5 px-4 pb-8 pt-2"
      refreshControl={
        <RefreshControl
          onRefresh={() => void report.refetch()}
          refreshing={report.isRefetching}
          tintColor={tintColor}
        />
      }
    >
      <ReportBody report={data} />
    </ScrollView>
  )
}

function ReportProblem({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const unknownToken = error instanceof BackendError && error.status === 404
  return (
    <>
      <Ionicons color="#D97706" name={unknownToken ? 'help-circle' : 'cloud-offline'} size={48} />
      <Text className="text-center text-2xl font-bold text-neutral-900 dark:text-white">
        {unknownToken ? 'CoinGecko does not know this token' : 'The report could not be loaded'}
      </Text>
      <Text className="text-center text-base leading-6 text-neutral-600 dark:text-neutral-300">
        {unknownToken
          ? 'Without data there is nothing to check, so Guarded will not help you buy it. A token this new or this obscure is a risk in itself.'
          : error instanceof Error
            ? error.message
            : 'Something went wrong.'}
      </Text>
      {unknownToken ? null : (
        <Button onPress={onRetry} size="lg">
          Try again
        </Button>
      )}
    </>
  )
}

function ReportBody({ report }: { report: Report }) {
  const { toast } = useToast()
  const { mutedColor } = useTheme()
  const { rules, source } = useRules()
  const evaluation = useMemo(() => evaluateRules(report.facts, rules), [report.facts, rules])
  const extra = report.checks.filter((check) => check.enforced === 'info')
  const change = Number(report.price.change?.h24 ?? report.chart.changePct)

  return (
    <>
      <View className="flex-row items-center gap-3">
        <GuardUiTokenAvatar imageUrl={report.imageUrl} size={52} symbol={report.symbol} />
        <View className="flex-1">
          <Text className="text-2xl font-bold text-neutral-900 dark:text-white" numberOfLines={1}>
            {report.symbol ?? 'Unknown token'}
          </Text>
          <Text className="text-sm text-neutral-500 dark:text-neutral-400" numberOfLines={1}>
            {report.name ?? 'No name on CoinGecko'}
          </Text>
        </View>
        <Pressable
          accessibilityLabel="Copy the token address"
          accessibilityRole="button"
          className="flex-row items-center gap-1 rounded-full bg-neutral-100 px-3 py-2 dark:bg-neutral-900"
          hitSlop={6}
          onPress={() => {
            void Clipboard.setStringAsync(report.mint)
            toast.show({ label: 'Address copied', variant: 'success' })
          }}
        >
          <Text className="text-sm font-medium text-neutral-700 dark:text-neutral-200">
            {shortAddress(report.mint)}
          </Text>
          <Ionicons color={mutedColor} name="copy-outline" size={14} />
        </Pressable>
      </View>

      {report.resolvedFromPool ? (
        <Text className="text-sm leading-5 text-neutral-600 dark:text-neutral-300">
          The address you gave is a trading pool. This report is for the token that pool trades.
        </Text>
      ) : null}

      <GuardUiVerdictBanner evaluation={evaluation} guardable={report.guardable} />

      <GuardFeatureReportAction evaluation={evaluation} report={report} />

      <WatchToggle report={report} />

      <Card className="gap-3 p-5">
        <View className="flex-row items-end justify-between gap-3">
          <View className="flex-1">
            <Text className="text-sm text-neutral-500 dark:text-neutral-400">Price</Text>
            <Text className="text-3xl font-bold text-neutral-900 dark:text-white">{formatUsd(report.price.usd)}</Text>
            {report.price.sol ? (
              <Text className="text-sm text-neutral-500 dark:text-neutral-400">{`${formatSmall(report.price.sol)} SOL`}</Text>
            ) : null}
          </View>
          {Number.isFinite(change) ? (
            <View
              className={
                change >= 0
                  ? 'rounded-full bg-emerald-100 px-3 py-1 dark:bg-emerald-950'
                  : 'rounded-full bg-red-100 px-3 py-1 dark:bg-red-950'
              }
            >
              <Text
                className={
                  change >= 0
                    ? 'font-semibold text-emerald-700 dark:text-emerald-300'
                    : 'font-semibold text-red-700 dark:text-red-300'
                }
              >
                {`${change >= 0 ? '+' : ''}${change.toFixed(1)}% · 24h`}
              </Text>
            </View>
          ) : null}
        </View>
        {report.chart.points.length > 1 ? (
          <GuardUiSparkline points={report.chart.points} />
        ) : (
          <Text className="text-sm text-neutral-500 dark:text-neutral-400">No price history yet.</Text>
        )}
        <GuardUiAttribution text={`${report.attribution} · hourly, last 24 hours`} />
      </Card>

      <Card className="p-5">
        <Card.Title className="text-lg font-bold">Your rules</Card.Title>
        <Card.Description className="leading-5">
          {source === 'on-chain'
            ? 'From your rules account on-chain. A guarded buy is held to exactly these.'
            : 'The default rules. You can set your own in the Rules tab.'}
        </Card.Description>
        <View className="mt-2">
          {evaluation.rules.map((rule, index) => (
            <View className={index ? 'border-t border-neutral-200 dark:border-neutral-800' : undefined} key={rule.id}>
              <GuardUiRuleRow rule={rule} />
            </View>
          ))}
        </View>
      </Card>

      {extra.length ? (
        <Card className="gap-1 p-5">
          <Card.Title className="text-lg font-bold">Also worth knowing</Card.Title>
          <Card.Description className="leading-5">
            Shown for your judgement. The guard does not enforce these.
          </Card.Description>
          <View className="mt-2 gap-3">
            {extra.map((check) => (
              <InfoRow check={check} key={check.id} />
            ))}
          </View>
        </Card>
      ) : null}

      {report.pool ? (
        <Card className="gap-3 p-5">
          <Card.Title className="text-lg font-bold">The pool</Card.Title>
          <GuardUiFact
            label="Pool"
            value={`${report.pool.name ?? shortAddress(report.pool.address ?? '')}${report.pool.dex ? ` · ${report.pool.dex}` : ''}`}
          />
          <GuardUiFact
            label="Liquidity"
            value={`${formatUsd(report.pool.reserveUsd)}${report.pool.reserveSol ? ` · about ${formatSol(report.pool.reserveSol)} of it in SOL` : ''}`}
          />
          <GuardUiFact label="Volume, 24h" value={formatUsd(report.pool.volumeUsd.h24)} />
          {report.holders?.count ? (
            <GuardUiFact label="Holders" value={report.holders.count.toLocaleString('en-US')} />
          ) : null}
          <GuardUiAttribution />
        </Card>
      ) : null}

      <GuardUiModeBanner />
    </>
  )
}

const DOT: Record<CheckStatus, string> = { danger: '#DC2626', ok: '#059669', unknown: '#9CA3AF', warn: '#D97706' }

/** Adds the token to the rug alarm, or takes it off. */
function WatchToggle({ report }: { report: Report }) {
  const { tintColor } = useTheme()
  const watched = useWatched()
  const { alarmSlots, verified } = useSeeker()
  const watching = watched.some((token) => token.mint === report.mint)
  if (!report.guardable) {
    return null
  }
  const full = !watching && !hasFreeAlarmSlot(watched.length, alarmSlots)
  return (
    <View className="gap-2">
      <Button
        isDisabled={full}
        onPress={() => {
          if (watching) {
            unwatchToken(report.mint)
          } else if (
            watchToken(
              { imageUrl: report.imageUrl, mint: report.mint, name: report.name, symbol: report.symbol },
              alarmSlots,
            )
          ) {
            void askForNotifications()
          }
        }}
        variant="outline"
      >
        <Ionicons color={tintColor} name={watching ? 'notifications' : 'notifications-outline'} size={18} />
        <Button.Label>{watching ? 'Alarm is on · tap to stop' : 'Alarm me if this rugs'}</Button.Label>
      </Button>
      {full ? (
        <Text className="text-sm leading-5 text-neutral-600 dark:text-neutral-300">
          {`All ${alarmSlots} alarm slots are in use. Stop watching a token in Alarms to free one.`}
          {verified ? '' : ` A wallet with a Seeker Genesis Token gets ${ALARM_SLOTS.seeker}.`}
        </Text>
      ) : null}
    </View>
  )
}

function InfoRow({ check }: { check: ReportCheck }) {
  return (
    <View className="flex-row gap-3">
      <View style={{ backgroundColor: DOT[check.status], borderRadius: 5, height: 10, marginTop: 6, width: 10 }} />
      <View className="flex-1">
        <Text className="text-base font-semibold text-neutral-900 dark:text-white">{check.title}</Text>
        <Text className="text-sm leading-5 text-neutral-700 dark:text-neutral-300">{check.text}</Text>
      </View>
    </View>
  )
}
