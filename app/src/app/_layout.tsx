import '../global.css'

import Ionicons from '@expo/vector-icons/Ionicons'
import { Tabs } from 'expo-router/js-tabs'
import { AppProviders } from '@/features/core/data-access/app-providers'
import { useUnseenAlerts } from '@/features/guard/data-access/alarms'
import { GuardFeatureAlarmWatcher } from '@/features/guard/guard-feature-alarm-watcher'
import { GuardUiServerNotice } from '@/features/guard/ui/guard-ui-server-notice'
import { useTheme } from '@/features/shell/data-access/use-theme'

export default function Layout() {
  return (
    <AppProviders>
      <AppTabs />
    </AppProviders>
  )
}

function AppTabs() {
  const { backgroundColor, isDark, mutedColor, tintColor } = useTheme()
  const unseenAlerts = useUnseenAlerts()

  return (
    <>
      <GuardFeatureAlarmWatcher />
      <Tabs
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor },
          tabBarActiveTintColor: tintColor,
          tabBarHideOnKeyboard: true,
          tabBarInactiveTintColor: mutedColor,
          tabBarStyle: {
            backgroundColor,
            borderTopColor: isDark ? '#1F2937' : '#E5E7EB',
          },
        }}
      >
        <Tabs.Screen
          name="(guard)"
          options={{
            tabBarIcon: ({ color, focused, size }) => (
              <Ionicons
                color={color as string}
                name={focused ? 'shield-checkmark' : 'shield-checkmark-outline'}
                size={size}
              />
            ),
            title: 'Guard',
          }}
        />
        <Tabs.Screen
          name="alarms"
          options={{
            tabBarBadge: unseenAlerts || undefined,
            tabBarIcon: ({ color, focused, size }) => (
              <Ionicons
                color={color as string}
                name={focused ? 'notifications' : 'notifications-outline'}
                size={size}
              />
            ),
            title: 'Alarms',
          }}
        />
        <Tabs.Screen
          name="rules"
          options={{
            tabBarIcon: ({ color, focused, size }) => (
              <Ionicons color={color as string} name={focused ? 'options' : 'options-outline'} size={size} />
            ),
            title: 'Rules',
          }}
        />
        <Tabs.Screen
          name="wallet"
          options={{
            tabBarIcon: ({ color, focused, size }) => (
              <Ionicons color={color as string} name={focused ? 'wallet' : 'wallet-outline'} size={size} />
            ),
            title: 'Wallet',
          }}
        />
        {/* The template's developer tools stay reachable by link, but are not a tab. */}
        <Tabs.Screen name="tools" options={{ href: null }} />
        <Tabs.Screen
          name="settings"
          options={{
            tabBarIcon: ({ color, focused, size }) => (
              <Ionicons color={color as string} name={focused ? 'settings' : 'settings-outline'} size={size} />
            ),
            title: 'Settings',
          }}
        />
      </Tabs>
      <GuardUiServerNotice />
    </>
  )
}
