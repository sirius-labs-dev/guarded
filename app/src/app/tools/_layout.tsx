import { Redirect } from 'expo-router'
import { Stack } from 'expo-router/stack'

import { useTheme } from '@/features/shell/data-access/use-theme'

export default function ToolsLayout() {
  const { navigationHeaderOptions } = useTheme()

  // The template's developer tools (sign a message, send a memo) are for debug builds only.
  if (!__DEV__) return <Redirect href="/" />

  return (
    <Stack screenOptions={{ gestureEnabled: true, ...navigationHeaderOptions }}>
      <Stack.Screen name="index" options={{ title: 'Tools' }} />
      <Stack.Screen name="network" options={{ title: 'Network tools' }} />
      <Stack.Screen name="transaction" options={{ title: 'Transaction tools' }} />
      <Stack.Screen name="wallet-actions" options={{ title: 'Wallet actions' }} />
    </Stack>
  )
}
