import '../global.css'

import { IBMPlexMono_400Regular } from '@expo-google-fonts/ibm-plex-mono/400Regular'
import { IBMPlexMono_500Medium } from '@expo-google-fonts/ibm-plex-mono/500Medium'
import { IBMPlexSans_400Regular } from '@expo-google-fonts/ibm-plex-sans/400Regular'
import { IBMPlexSans_500Medium } from '@expo-google-fonts/ibm-plex-sans/500Medium'
import { Spectral_500Medium } from '@expo-google-fonts/spectral/500Medium'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useFonts } from 'expo-font'
import { Tabs } from 'expo-router/js-tabs'
import * as SplashScreen from 'expo-splash-screen'
import { useEffect } from 'react'
import { Uniwind } from 'uniwind'

import { AppProviders } from '@/features/core/data-access/app-providers'
import { useUnseenAlerts } from '@/features/guard/data-access/alarms'
import { GuardFeatureAlarmWatcher } from '@/features/guard/guard-feature-alarm-watcher'
import { GuardUiServerNotice } from '@/features/guard/ui/guard-ui-server-notice'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { fonts, palette } from '@/features/shell/util/palette'

// Guarded is designed for a dark screen: one theme, whatever the system is set to.
Uniwind.setTheme('dark')

// The splash screen stays until the fonts are in, so no screen is drawn in a fallback face first.
void SplashScreen.preventAutoHideAsync().catch(() => undefined)

export default function Layout() {
  // The names here are the ones global.css and palette.ts use.
  const [loaded, failed] = useFonts({
    IBMPlexMono_400Regular,
    IBMPlexMono_500Medium,
    IBMPlexSans_400Regular,
    IBMPlexSans_500Medium,
    Spectral_500Medium,
  })
  // A font that fails to load must not keep the app closed: the system face is used instead.
  const ready = loaded || failed !== null

  useEffect(() => {
    if (ready) {
      void SplashScreen.hideAsync().catch(() => undefined)
    }
  }, [ready])

  if (!ready) {
    return null
  }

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
          tabBarLabelStyle: { fontFamily: fonts.uiMedium, fontSize: 11 },
          tabBarStyle: {
            backgroundColor,
            borderTopColor: isDark ? palette.border : '#E5E7EB',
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
