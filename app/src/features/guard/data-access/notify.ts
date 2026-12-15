// Notifications for rug alarms. Two ways in:
// - Push: when the device has an Expo push token, the backend sends each alarm through
//   Expo's push service (Firebase Cloud Messaging on Android), so it arrives even when
//   Guarded is closed.
// - Local: while the app runs it asks the backend for alarms and raises the notification
//   itself. This is the only way on a device without a push token (no Google Play services).
// Only one of the two shows an alarm: in the foreground the local one, in the background
// the push (see `handleNotification` and `showAlarm`).

import Constants from 'expo-constants'
import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import { atom } from 'nanostores'
import { AppState, Platform } from 'react-native'

import type { AlarmAlert } from '@/features/guard/util/watches'
import { palette } from '@/features/shell/util/palette'

/** Must equal the channel the backend names in its pushes (backend/src/push.ts). */
export const ALARM_CHANNEL = 'rug-alarms'

const PROJECT_ID = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId

const appIsActive = () => AppState.currentState === 'active'

// In the foreground the app raises the alarm itself, so a push of the same alarm is not shown.
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const trigger = notification.request.trigger as { type?: string } | null
    const show = !(trigger?.type === 'push' && appIsActive())
    return { shouldPlaySound: show, shouldSetBadge: false, shouldShowBanner: show, shouldShowList: show }
  },
})

let channelReady: Promise<unknown> | null = null
function ensureChannel() {
  if (Platform.OS !== 'android') {
    return Promise.resolve()
  }
  channelReady ??= Notifications.setNotificationChannelAsync(ALARM_CHANNEL, {
    description: 'A token you hold or watch lost liquidity or price sharply.',
    importance: AndroidImportance.MAX,
    lightColor: palette.danger,
    name: 'Rug alarms',
    vibrationPattern: [0, 300, 150, 300],
  }).catch(() => undefined)
  return channelReady
}

export async function notificationsAllowed(): Promise<boolean> {
  const status = await Notifications.getPermissionsAsync().catch(() => null)
  return !!status?.granted
}

/** This device's Expo push token, once it has one; null without one. */
export const $pushToken = atom<string | null>(null)

let tokenRequest: Promise<string | null> | null = null

/**
 * Gets the Expo push token when notifications are allowed. Fails quietly (null) on a
 * device that cannot receive pushes; the local notifications still work there.
 */
export async function loadPushToken(): Promise<string | null> {
  if (Platform.OS !== 'android' || !PROJECT_ID || !(await notificationsAllowed())) {
    return null
  }
  tokenRequest ??= Promise.race([
    Notifications.getExpoPushTokenAsync({ projectId: PROJECT_ID }).then((result) => result.data),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 15_000)),
  ])
    .catch(() => null)
    .then((token) => {
      if (token) {
        $pushToken.set(token)
      } else {
        tokenRequest = null
      }
      return token
    })
  return tokenRequest
}

/** Asks for the notification permission (Android 13 and later show a system dialog). */
export async function askForNotifications(): Promise<boolean> {
  await ensureChannel()
  let allowed = await notificationsAllowed()
  if (!allowed) {
    const status = await Notifications.requestPermissionsAsync().catch(() => null)
    allowed = !!status?.granted
  }
  if (allowed) {
    void loadPushToken()
  }
  return allowed
}

let pushDelivery = false

/** Set once the backend has this device's push token, so it sends alarms as pushes. */
export function setPushDelivery(on: boolean) {
  pushDelivery = on
}

/**
 * Raises one alarm on the device. Without the permission it still appears in the Alarms
 * tab. In the background it is left to the push, when the backend sends one.
 */
export async function showAlarm(alert: AlarmAlert) {
  await ensureChannel()
  if (!(await notificationsAllowed()) || (pushDelivery && !appIsActive()) || (await alreadyShown(alert.title))) {
    return
  }
  await Notifications.scheduleNotificationAsync({
    content: {
      body: alert.body,
      color: palette.danger,
      data: { cluster: alert.cluster, kind: alert.kind, mint: alert.mint },
      title: alert.title,
    },
    trigger: { channelId: ALARM_CHANNEL },
  }).catch(() => undefined)
}

const handled = new Set<string>()
const tappedTitles = new Set<string>()

/**
 * True when this alarm already reached the user as a push: it is still in the shade, or the
 * user tapped it (which removed it there and may have opened the app). The app then does
 * not raise a second copy of it.
 */
async function alreadyShown(title: string): Promise<boolean> {
  if (tappedTitles.has(title)) {
    return true
  }
  const [presented, last] = await Promise.all([
    Notifications.getPresentedNotificationsAsync().catch(() => []),
    Notifications.getLastNotificationResponseAsync().catch(() => null),
  ])
  return (
    presented.some((notification) => notification.request.content.title === title) ||
    last?.notification.request.content.title === title
  )
}

/**
 * Calls back with the token of an alarm the user tapped, including the one that opened the
 * app from a closed state (pass `includeLaunch` once the app can route it).
 */
export function onAlarmTapped(handler: (alarm: { cluster: string; mint: string }) => void, includeLaunch: boolean) {
  const handle = (response: Notifications.NotificationResponse) => {
    const id = response.notification.request.identifier
    const title = response.notification.request.content.title
    if (title) {
      tappedTitles.add(title)
    }
    const data = response.notification.request.content.data as { cluster?: unknown; mint?: unknown } | undefined
    if (handled.has(id) || typeof data?.mint !== 'string' || typeof data.cluster !== 'string') {
      return
    }
    handled.add(id)
    void Notifications.clearLastNotificationResponseAsync().catch(() => undefined)
    handler({ cluster: data.cluster, mint: data.mint })
  }
  const subscription = Notifications.addNotificationResponseReceivedListener(handle)
  if (includeLaunch) {
    void Notifications.getLastNotificationResponseAsync()
      .then((response) => response && handle(response))
      .catch(() => undefined)
  }
  return () => subscription.remove()
}
