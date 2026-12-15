import Ionicons from '@expo/vector-icons/Ionicons'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'

import { markAlertsSeen, unwatchToken, useAlerts } from '@/features/guard/data-access/alarms'
import { askForNotifications, notificationsAllowed } from '@/features/guard/data-access/notify'
import { useAlarmSync } from '@/features/guard/data-access/use-alarm-sync'
import { GuardUiAttribution } from '@/features/guard/ui/guard-ui-attribution'
import { GuardUiTokenAvatar } from '@/features/guard/ui/guard-ui-token-avatar'
import { formatDuration, formatUnits, shortAddress } from '@/features/guard/util/format'
import { reportHref, sellHref } from '@/features/guard/util/routes'
import { type AlarmAlert, timeAgo } from '@/features/guard/util/watches'
import { ShellUiButton } from '@/features/shell/ui/shell-ui-button'
import { ShellUiNote } from '@/features/shell/ui/shell-ui-note'
import { ShellUiSection } from '@/features/shell/ui/shell-ui-section'
import { ShellUiTag } from '@/features/shell/ui/shell-ui-tag'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'
import { palette } from '@/features/shell/util/palette'
import { useSeeker } from '@/features/wallet/data-access/use-seeker'
import { ALARM_SLOTS, alarmSlotsLine } from '@/features/wallet/util/seeker'

/** The rug alarm: what came in, what is being watched, and the way out. */
export function GuardFeatureAlarms() {
  const router = useRouter()
  const alerts = useAlerts()
  const { checkedAt, holdings, problem, pushOn, registry, rules, watched, watches } = useAlarmSync()
  const seeker = useSeeker()
  const [allowed, setAllowed] = useState<boolean | null>(null)

  useEffect(() => {
    void notificationsAllowed().then(setAllowed)
  }, [])
  // Opening the tab is what "seen" means; alarms that arrive while it is open count too.
  useFocusEffect(
    useCallback(() => {
      markAlertsSeen()
    }, []),
  )
  useEffect(() => {
    markAlertsSeen()
  }, [alerts])

  // Where an alarm leads: the guarded exit when it is a demo pool, otherwise the report.
  const realMintOf = (alert: AlarmAlert) =>
    alert.cluster === 'devnet'
      ? registry?.scenarios.find((scenario) => scenario.mirrorMint === alert.mint)?.realMint
      : alert.mint
  const isHeld = (realMint: string | undefined) => holdings.some((holding) => holding.mint === realMint)
  const watchedOnly = watched.filter((token) => !isHeld(token.mint))

  return (
    <ScrollView className="flex-1 bg-background" contentContainerClassName="gap-6 px-5 pb-10 pt-3">
      <ShellUiText tone="muted">
        Guarded watches the pools of the tokens you bought through it, and any token you ask it to. When liquidity or
        price falls sharply you get an alarm, with a guarded exit one tap away.
      </ShellUiText>

      {allowed === false ? (
        <View className="gap-3">
          <ShellUiNote icon="notifications-off-outline" tone="warning">
            Notifications are off, so an alarm only shows up in this list.
          </ShellUiNote>
          <ShellUiButton label="Allow notifications" onPress={() => void askForNotifications().then(setAllowed)} />
        </View>
      ) : null}

      <ShellUiSection className="gap-1" label="Alarms">
        {alerts.length ? (
          alerts.map((alert, index) => {
            const realMint = realMintOf(alert)
            const canExit = alert.cluster === 'devnet' && isHeld(realMint)
            return (
              <View
                className={index ? 'gap-3 border-t border-border py-4' : 'gap-3 pb-4 pt-2'}
                key={`${alert.at}:${alert.cluster}:${alert.mint}:${alert.kind}`}
              >
                <View className="flex-row gap-3">
                  <Ionicons color={palette.danger} name="warning-outline" size={20} style={{ marginTop: 1 }} />
                  <View className="flex-1 gap-1">
                    <ShellUiText variant="title">{alert.title}</ShellUiText>
                    <ShellUiText variant="small">{alert.body.replace(/ ?Tap for a guarded exit\.?/, '')}</ShellUiText>
                    <ShellUiText tone="faint" variant="data">
                      {`${timeAgo(alert.at)} · ${alert.cluster === 'devnet' ? 'devnet demo pool, read on-chain' : "CoinGecko's live stream"}`}
                    </ShellUiText>
                  </View>
                </View>
                {realMint ? (
                  <View className="flex-row gap-3">
                    {canExit ? (
                      <ShellUiButton
                        grow
                        label="Guarded exit"
                        onPress={() => router.push(sellHref(realMint))}
                        variant="primary"
                      />
                    ) : null}
                    <ShellUiButton grow label="Open the report" onPress={() => router.push(reportHref(realMint))} />
                  </View>
                ) : null}
              </View>
            )
          })
        ) : (
          <View className="py-2">
            <ShellUiNote tone="success">No alarms. Nothing you watch has fallen sharply.</ShellUiNote>
          </View>
        )}
      </ShellUiSection>

      <ShellUiSection className="gap-1">
        <View className="flex-row items-center justify-between gap-3">
          <ShellUiText variant="label">Watching</ShellUiText>
          {seeker.badge ? <ShellUiTag label={seeker.badge} tone="success" /> : null}
        </View>
        {holdings.length || watchedOnly.length ? (
          <View>
            {holdings.map((holding, index) => (
              <View
                className={
                  index ? 'flex-row items-center gap-3 border-t border-border py-3' : 'flex-row items-center gap-3 py-3'
                }
                key={holding.mirrorMint}
              >
                <GuardUiTokenAvatar imageUrl={null} size={32} symbol={holding.symbol} />
                <View className="flex-1 gap-0.5">
                  <ShellUiText className="font-data-medium" selectable>
                    {`${formatUnits(holding.amount, holding.decimals)} ${holding.symbol}`}
                  </ShellUiText>
                  <ShellUiText variant="small">
                    Bought through the guard. Its demo pool is read on devnet; the real token is on CoinGecko&apos;s
                    live stream.
                  </ShellUiText>
                </View>
                <ShellUiButton
                  accessibilityLabel={`Guarded exit of ${holding.symbol}`}
                  compact
                  label="Exit"
                  onPress={() => router.push(sellHref(holding.mint))}
                />
              </View>
            ))}
            {watchedOnly.map((token, index) => (
              <View
                className={
                  index || holdings.length
                    ? 'flex-row items-center gap-3 border-t border-border py-3'
                    : 'flex-row items-center gap-3 py-3'
                }
                key={token.mint}
              >
                <Pressable
                  accessibilityLabel={`Open the report for ${token.symbol ?? token.mint}`}
                  accessibilityRole="button"
                  className="flex-1 flex-row items-center gap-3 active:opacity-60"
                  onPress={() => router.push(reportHref(token.mint))}
                >
                  <GuardUiTokenAvatar imageUrl={token.imageUrl} size={32} symbol={token.symbol} />
                  <View className="flex-1 gap-0.5">
                    <ShellUiText className="font-ui-medium" numberOfLines={1}>
                      {token.symbol ?? shortAddress(token.mint, 6)}
                    </ShellUiText>
                    <ShellUiText variant="small">Price and pool liquidity, live from CoinGecko</ShellUiText>
                  </View>
                </Pressable>
                <Pressable
                  accessibilityLabel={`Stop watching ${token.symbol ?? token.mint}`}
                  accessibilityRole="button"
                  className="active:opacity-60"
                  hitSlop={12}
                  onPress={() => unwatchToken(token.mint)}
                >
                  <Ionicons color={palette.faint} name="close" size={20} />
                </Pressable>
              </View>
            ))}
          </View>
        ) : (
          <ShellUiText className="py-2" tone="muted">
            Nothing yet. Buy a token through the guard, or tap “Alarm me if this rugs” on any report.
          </ShellUiText>
        )}
        <ShellUiText className="pt-1" tone="faint" variant="small">
          {`${alarmSlotsLine(watched.length, seeker.alarmSlots)}. `}
          {seeker.verified
            ? `This wallet holds a Seeker Genesis Token, so it gets ${ALARM_SLOTS.seeker} instead of ${ALARM_SLOTS.standard}. `
            : `A wallet with a Seeker Genesis Token gets ${ALARM_SLOTS.seeker}. `}
          Tokens you bought through the guard are always watched and use no slot.
        </ShellUiText>
      </ShellUiSection>

      <ShellUiSection label="What sets it off">
        <ShellUiText tone="foreground" variant="small">
          {rules
            ? `Pool liquidity down ${rules.liquidityDropPct}% or price down ${rules.priceDropPct}% within ${formatDuration(rules.windowSec)}.`
            : 'A sharp fall of pool liquidity or price within a few minutes.'}
          {' Real tokens are followed on CoinGecko’s WebSocket stream; devnet demo pools are read from the chain.'}
        </ShellUiText>
        <ShellUiText selectable tone="faint" variant="small">
          {problem
            ? `The alarm service cannot be reached right now: ${problem.message}`
            : watches.length
              ? checkedAt
                ? `Watching ${watches.length} ${watches.length === 1 ? 'pool' : 'pools'}. Last checked ${new Date(checkedAt).toLocaleTimeString()}.`
                : `Watching ${watches.length} ${watches.length === 1 ? 'pool' : 'pools'}.`
              : 'Not watching anything yet.'}
          {pushOn
            ? ' Alarms arrive as push notifications, also when Guarded is closed. The alarm service gets a random id and this device’s push token, never your wallet address.'
            : ' Alarms arrive while Guarded is running. Only a random id is sent to the alarm service, never your wallet address.'}
        </ShellUiText>
        <GuardUiAttribution />
      </ShellUiSection>
    </ScrollView>
  )
}
