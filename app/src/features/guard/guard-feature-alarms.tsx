import Ionicons from '@expo/vector-icons/Ionicons'
import { useFocusEffect, useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { Chip } from 'heroui-native/chip'
import { useCallback, useEffect, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'

import { markAlertsSeen, unwatchToken, useAlerts } from '@/features/guard/data-access/alarms'
import { askForNotifications, notificationsAllowed } from '@/features/guard/data-access/notify'
import { useAlarmSync } from '@/features/guard/data-access/use-alarm-sync'
import { GuardUiAttribution } from '@/features/guard/ui/guard-ui-attribution'
import { GuardUiTokenAvatar } from '@/features/guard/ui/guard-ui-token-avatar'
import { formatDuration, formatUnits, shortAddress } from '@/features/guard/util/format'
import { reportHref, sellHref } from '@/features/guard/util/routes'
import { type AlarmAlert, timeAgo } from '@/features/guard/util/watches'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { useSeeker } from '@/features/wallet/data-access/use-seeker'
import { ALARM_SLOTS, alarmSlotsLine } from '@/features/wallet/util/seeker'

const SECTION = 'text-sm font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400'

/** The rug alarm: what came in, what is being watched, and the way out. */
export function GuardFeatureAlarms() {
  const router = useRouter()
  const { mutedColor } = useTheme()
  const alerts = useAlerts()
  const { checkedAt, holdings, problem, registry, rules, watched, watches } = useAlarmSync()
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
    <ScrollView className="flex-1 bg-white dark:bg-black" contentContainerClassName="gap-5 px-4 pb-10 pt-2">
      <Text className="text-base leading-6 text-neutral-600 dark:text-neutral-300">
        Guarded watches the pools of the tokens you bought through it, and any token you ask it to. When liquidity or
        price falls sharply you get an alarm, with a guarded exit one tap away.
      </Text>

      {allowed === false ? (
        <View className="gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950">
          <Text className="text-sm leading-5 text-amber-900 dark:text-amber-100">
            Notifications are off, so an alarm only shows up in this list.
          </Text>
          <Button onPress={() => void askForNotifications().then(setAllowed)} variant="outline">
            Allow notifications
          </Button>
        </View>
      ) : null}

      <View className="gap-2">
        <Text className={SECTION}>Alarms</Text>
        {alerts.length ? (
          alerts.map((alert) => {
            const realMint = realMintOf(alert)
            const canExit = alert.cluster === 'devnet' && isHeld(realMint)
            return (
              <View
                className="gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 dark:border-red-900 dark:bg-red-950"
                key={`${alert.at}:${alert.cluster}:${alert.mint}:${alert.kind}`}
              >
                <View className="flex-row gap-3">
                  <Ionicons color="#DC2626" name="warning" size={22} style={{ marginTop: 1 }} />
                  <View className="flex-1 gap-1">
                    <Text className="text-base font-bold text-red-900 dark:text-red-100">{alert.title}</Text>
                    <Text className="text-sm leading-5 text-red-800 dark:text-red-200">
                      {alert.body.replace(/ ?Tap for a guarded exit\.?/, '')}
                    </Text>
                    <Text className="text-xs text-red-700 dark:text-red-300">
                      {`${timeAgo(alert.at)} · ${alert.cluster === 'devnet' ? 'devnet demo pool, read on-chain' : "CoinGecko's live stream"}`}
                    </Text>
                  </View>
                </View>
                {realMint ? (
                  <View className="flex-row gap-3">
                    {canExit ? (
                      <Button className="flex-1" onPress={() => router.push(sellHref(realMint))} variant="danger">
                        Guarded exit
                      </Button>
                    ) : null}
                    <Button className="flex-1" onPress={() => router.push(reportHref(realMint))} variant="outline">
                      Open the report
                    </Button>
                  </View>
                ) : null}
              </View>
            )
          })
        ) : (
          <Card className="flex-row items-center gap-3 p-5">
            <Ionicons color="#059669" name="checkmark-circle" size={22} />
            <Text className="flex-1 text-base text-neutral-700 dark:text-neutral-200">
              No alarms. Nothing you watch has fallen sharply.
            </Text>
          </Card>
        )}
      </View>

      <View className="gap-2">
        <View className="flex-row items-center justify-between gap-3">
          <Text className={SECTION}>Watching</Text>
          {seeker.badge ? (
            <Chip color="success" size="sm" variant="soft">
              {seeker.badge}
            </Chip>
          ) : null}
        </View>
        {holdings.length || watchedOnly.length ? (
          <Card className="px-4 py-1">
            {holdings.map((holding, index) => (
              <View
                className={
                  index
                    ? 'flex-row items-center gap-3 border-t border-neutral-200 py-3 dark:border-neutral-800'
                    : 'flex-row items-center gap-3 py-3'
                }
                key={holding.mirrorMint}
              >
                <GuardUiTokenAvatar imageUrl={null} size={36} symbol={holding.symbol} />
                <View className="flex-1">
                  <Text className="text-base font-semibold text-neutral-900 dark:text-white">
                    {`${formatUnits(holding.amount, holding.decimals)} ${holding.symbol}`}
                  </Text>
                  <Text className="text-sm leading-5 text-neutral-500 dark:text-neutral-400">
                    Bought through the guard. Its demo pool is read on devnet; the real token is on CoinGecko&apos;s
                    live stream.
                  </Text>
                </View>
                <Button onPress={() => router.push(sellHref(holding.mint))} size="sm" variant="outline">
                  Exit
                </Button>
              </View>
            ))}
            {watchedOnly.map((token, index) => (
              <View
                className={
                  index || holdings.length
                    ? 'flex-row items-center gap-3 border-t border-neutral-200 py-3 dark:border-neutral-800'
                    : 'flex-row items-center gap-3 py-3'
                }
                key={token.mint}
              >
                <Pressable
                  accessibilityLabel={`Open the report for ${token.symbol ?? token.mint}`}
                  accessibilityRole="button"
                  className="flex-1 flex-row items-center gap-3"
                  onPress={() => router.push(reportHref(token.mint))}
                >
                  <GuardUiTokenAvatar imageUrl={token.imageUrl} size={36} symbol={token.symbol} />
                  <View className="flex-1">
                    <Text className="text-base font-semibold text-neutral-900 dark:text-white" numberOfLines={1}>
                      {token.symbol ?? shortAddress(token.mint, 6)}
                    </Text>
                    <Text className="text-sm text-neutral-500 dark:text-neutral-400">
                      Price and pool liquidity, live from CoinGecko
                    </Text>
                  </View>
                </Pressable>
                <Pressable
                  accessibilityLabel={`Stop watching ${token.symbol ?? token.mint}`}
                  accessibilityRole="button"
                  hitSlop={10}
                  onPress={() => unwatchToken(token.mint)}
                >
                  <Ionicons color={mutedColor} name="close-circle" size={22} />
                </Pressable>
              </View>
            ))}
          </Card>
        ) : (
          <Card className="p-5">
            <Text className="text-base leading-6 text-neutral-700 dark:text-neutral-200">
              Nothing yet. Buy a token through the guard, or tap “Alarm me if this rugs” on any report.
            </Text>
          </Card>
        )}
        <Text className="text-xs leading-4 text-neutral-500 dark:text-neutral-400">
          {`${alarmSlotsLine(watched.length, seeker.alarmSlots)}. `}
          {seeker.verified
            ? `This wallet holds a Seeker Genesis Token, so it gets ${ALARM_SLOTS.seeker} instead of ${ALARM_SLOTS.standard}. `
            : `A wallet with a Seeker Genesis Token gets ${ALARM_SLOTS.seeker}. `}
          Tokens you bought through the guard are always watched and use no slot.
        </Text>
      </View>

      <Card className="gap-2 p-5">
        <Card.Title className="text-lg font-bold">What sets it off</Card.Title>
        <Text className="text-sm leading-5 text-neutral-700 dark:text-neutral-300">
          {rules
            ? `Pool liquidity down ${rules.liquidityDropPct}% or price down ${rules.priceDropPct}% within ${formatDuration(rules.windowSec)}.`
            : 'A sharp fall of pool liquidity or price within a few minutes.'}
          {' Real tokens are followed on CoinGecko’s WebSocket stream; devnet demo pools are read from the chain.'}
        </Text>
        <Text className="text-xs leading-4 text-neutral-500 dark:text-neutral-400">
          {problem
            ? `The alarm service cannot be reached right now: ${problem.message}`
            : watches.length
              ? checkedAt
                ? `Watching ${watches.length} ${watches.length === 1 ? 'pool' : 'pools'}. Last checked ${new Date(checkedAt).toLocaleTimeString()}.`
                : `Watching ${watches.length} ${watches.length === 1 ? 'pool' : 'pools'}.`
              : 'Not watching anything yet.'}
          {
            ' Alarms arrive while Guarded is running. Only a random id is sent to the alarm service, never your wallet address.'
          }
        </Text>
        <GuardUiAttribution />
      </Card>
    </ScrollView>
  )
}
