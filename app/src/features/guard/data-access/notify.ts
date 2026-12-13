// Local notifications for rug alarms. No push service is involved: the app asks the
// backend for alarms while it is running and raises the notification itself.

import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import { Platform } from 'react-native'

import type { AlarmAlert } from '@/features/guard/util/watches'
import { palette } from '@/features/shell/util/palette'

const CHANNEL = 'rug-alarms'

// Show an alarm as a banner even while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

let channelReady: Promise<unknown> | null = null
function ensureChannel() {
  if (Platform.OS !== 'android') {
    return Promise.resolve()
  }
  channelReady ??= Notifications.setNotificationChannelAsync(CHANNEL, {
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

/** Asks for the notification permission (Android 13 and later show a system dialog). */
export async function askForNotifications(): Promise<boolean> {
  await ensureChannel()
  if (await notificationsAllowed()) {
    return true
  }
  const status = await Notifications.requestPermissionsAsync().catch(() => null)
  return !!status?.granted
}

/** Raises one alarm on the device. Without the permission it still appears in the Alarms tab. */
export async function showAlarm(alert: AlarmAlert) {
  await ensureChannel()
  if (!(await notificationsAllowed())) {
    return
  }
  await Notifications.scheduleNotificationAsync({
    content: {
      body: alert.body,
      color: palette.danger,
      data: { cluster: alert.cluster, kind: alert.kind, mint: alert.mint },
      title: alert.title,
    },
    trigger: { channelId: CHANNEL },
  }).catch(() => undefined)
}

/** Calls back with the token of an alarm the user tapped. */
export function onAlarmTapped(handler: (alarm: { cluster: string; mint: string }) => void) {
  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response.notification.request.content.data as { cluster?: unknown; mint?: unknown } | undefined
    if (typeof data?.mint === 'string' && typeof data.cluster === 'string') {
      handler({ cluster: data.cluster, mint: data.mint })
    }
  })
  return () => subscription.remove()
}
