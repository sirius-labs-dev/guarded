import Ionicons from '@expo/vector-icons/Ionicons'
import * as Clipboard from 'expo-clipboard'
import { useToast } from 'heroui-native/toast'
import { useEffect, useMemo } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from 'react-native'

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
import { ShellUiButton } from '@/features/shell/ui/shell-ui-button'
import { ShellUiNote } from '@/features/shell/ui/shell-ui-note'
import { ShellUiSection } from '@/features/shell/ui/shell-ui-section'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'
import { palette } from '@/features/shell/util/palette'
import { useSeeker } from '@/features/wallet/data-access/use-seeker'
import { ALARM_SLOTS, hasFreeAlarmSlot } from '@/features/wallet/util/seeker'

/** The risk report: the answer first, then each rule with its reason, then the data behind it. */
export function GuardFeatureReport({ address }: { address: string }) {
  const report = useReport(address)
  const data = report.data

  useEffect(() => {
    if (data) {
      rememberToken({ imageUrl: data.imageUrl, mint: data.mint, name: data.name, symbol: data.symbol })
    }
  }, [data])

  if (!data) {
    return (
      <View className="flex-1 justify-center gap-4 bg-background p-5">
        {report.isError ? (
          <ReportProblem error={report.error} onRetry={() => void report.refetch()} />
        ) : (
          <View className="items-center gap-4">
            <ActivityIndicator color={palette.foreground} />
            <ShellUiText tone="muted">Reading CoinGecko and the chain…</ShellUiText>
          </View>
        )}
      </View>
    )
  }

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-6 px-5 pb-10 pt-3"
      refreshControl={
        <RefreshControl
          colors={[palette.foreground]}
          onRefresh={() => void report.refetch()}
          progressBackgroundColor={palette.surface}
          refreshing={report.isRefetching}
          tintColor={palette.foreground}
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
      <Ionicons
        color={palette.warning}
        name={unknownToken ? 'help-circle-outline' : 'cloud-offline-outline'}
        size={40}
      />
      <ShellUiText variant="verdict">
        {unknownToken ? 'CoinGecko does not know this token' : 'The report could not be loaded'}
      </ShellUiText>
      <ShellUiText selectable tone="muted">
        {unknownToken
          ? 'Without data there is nothing to check, so Guarded will not help you buy it. A token this new or this obscure is a risk in itself.'
          : error instanceof Error
            ? error.message
            : 'Something went wrong.'}
      </ShellUiText>
      {unknownToken ? null : <ShellUiButton label="Try again" onPress={onRetry} variant="primary" />}
    </>
  )
}

function ReportBody({ report }: { report: Report }) {
  const { toast } = useToast()
  const { rules, source } = useRules()
  const evaluation = useMemo(() => evaluateRules(report.facts, rules), [report.facts, rules])
  const extra = report.checks.filter((check) => check.enforced === 'info')
  const change = Number(report.price.change?.h24 ?? report.chart.changePct)

  return (
    <>
      <View className="flex-row items-center gap-3">
        <GuardUiTokenAvatar imageUrl={report.imageUrl} size={44} symbol={report.symbol} />
        <View className="flex-1">
          <ShellUiText numberOfLines={1} variant="title">
            {report.symbol ?? 'Unknown token'}
          </ShellUiText>
          <ShellUiText numberOfLines={1} variant="small">
            {report.name ?? 'No name on CoinGecko'}
          </ShellUiText>
        </View>
        <Pressable
          accessibilityLabel="Copy the token address"
          accessibilityRole="button"
          className="flex-row items-center gap-2 rounded-md border border-border px-2.5 py-1.5 active:opacity-60"
          hitSlop={8}
          onPress={() => {
            void Clipboard.setStringAsync(report.mint)
            toast.show({ label: 'Address copied', variant: 'success' })
          }}
        >
          <ShellUiText tone="muted" variant="data">
            {shortAddress(report.mint)}
          </ShellUiText>
          <Ionicons color={palette.faint} name="copy-outline" size={14} />
        </Pressable>
      </View>

      {report.resolvedFromPool ? (
        <ShellUiNote>
          The address you gave is a trading pool. This report is for the token that pool trades.
        </ShellUiNote>
      ) : null}

      <GuardUiVerdictBanner evaluation={evaluation} guardable={report.guardable} />

      <View className="gap-3">
        <GuardFeatureReportAction evaluation={evaluation} report={report} />
        <WatchToggle report={report} />
      </View>

      <ShellUiSection className="gap-1" label="Your rules">
        <ShellUiText variant="small">
          {source === 'on-chain'
            ? 'From your rules account on-chain. A guarded buy is held to exactly these.'
            : 'The default rules. You can set your own in the Rules tab.'}
        </ShellUiText>
        <View className="mt-1">
          {evaluation.rules.map((rule, index) => (
            <View className={index ? 'border-t border-border' : undefined} key={rule.id}>
              <GuardUiRuleRow rule={rule} />
            </View>
          ))}
        </View>
      </ShellUiSection>

      <ShellUiSection label="Price">
        <View className="flex-row items-end justify-between gap-3">
          <View className="flex-1 gap-0.5">
            <ShellUiText selectable variant="figure">
              {formatUsd(report.price.usd)}
            </ShellUiText>
            {report.price.sol ? (
              <ShellUiText tone="muted" variant="data">{`${formatSmall(report.price.sol)} SOL`}</ShellUiText>
            ) : null}
          </View>
          {Number.isFinite(change) ? (
            <ShellUiText tone="muted" variant="data">
              {`${change >= 0 ? '+' : '−'}${Math.abs(change).toFixed(1)}% · 24h`}
            </ShellUiText>
          ) : null}
        </View>
        {report.chart.points.length > 1 ? (
          <GuardUiSparkline points={report.chart.points} />
        ) : (
          <ShellUiText variant="small">No price history yet.</ShellUiText>
        )}
        <GuardUiAttribution text={`${report.attribution} · hourly, last 24 hours`} />
      </ShellUiSection>

      {extra.length ? (
        <ShellUiSection label="Also worth knowing">
          <ShellUiText variant="small">Shown for your judgement. The guard does not enforce these.</ShellUiText>
          <View className="gap-4 pt-1">
            {extra.map((check) => (
              <InfoRow check={check} key={check.id} />
            ))}
          </View>
        </ShellUiSection>
      ) : null}

      {report.pool ? (
        <ShellUiSection label="The pool">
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
        </ShellUiSection>
      ) : null}

      <GuardUiModeBanner />
    </>
  )
}

const DOT: Record<CheckStatus, string> = {
  danger: palette.danger,
  ok: palette.success,
  unknown: palette.faint,
  warn: palette.warning,
}

/** Adds the token to the rug alarm, or takes it off. */
function WatchToggle({ report }: { report: Report }) {
  const watched = useWatched()
  const { alarmSlots, verified } = useSeeker()
  const watching = watched.some((token) => token.mint === report.mint)
  if (!report.guardable) {
    return null
  }
  const full = !watching && !hasFreeAlarmSlot(watched.length, alarmSlots)
  return (
    <>
      <ShellUiButton
        disabled={full}
        icon={watching ? 'notifications' : 'notifications-outline'}
        label={watching ? 'Alarm is on · tap to stop' : 'Alarm me if this rugs'}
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
      />
      {full ? (
        <ShellUiText variant="small">
          {`All ${alarmSlots} alarm slots are in use. Stop watching a token in Alarms to free one.`}
          {verified ? '' : ` A wallet with a Seeker Genesis Token gets ${ALARM_SLOTS.seeker}.`}
        </ShellUiText>
      ) : null}
    </>
  )
}

function InfoRow({ check }: { check: ReportCheck }) {
  return (
    <View className="flex-row gap-3">
      <View style={{ backgroundColor: DOT[check.status], borderRadius: 4, height: 8, marginTop: 7, width: 8 }} />
      <View className="flex-1 gap-0.5">
        <ShellUiText className="font-ui-medium">{check.title}</ShellUiText>
        <ShellUiText variant="small">{check.text}</ShellUiText>
      </View>
    </View>
  )
}
