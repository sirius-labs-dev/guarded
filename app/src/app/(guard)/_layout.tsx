import { Stack } from 'expo-router/stack'

import { useTheme } from '@/features/shell/data-access/use-theme'

// A report opened from outside (Share sheet, link) still has the entry screen underneath it.
export const unstable_settings = { anchor: 'index' }

export default function GuardLayout() {
  const { navigationHeaderOptions } = useTheme()

  return (
    <Stack screenOptions={{ gestureEnabled: true, ...navigationHeaderOptions }}>
      <Stack.Screen name="index" options={{ title: 'Guarded' }} />
      <Stack.Screen name="scan" options={{ title: 'Scan a QR code' }} />
      <Stack.Screen name="report/[mint]" options={{ title: 'Risk report' }} />
      <Stack.Screen name="buy/[mint]" options={{ title: 'Guarded buy' }} />
      <Stack.Screen name="sell/[mint]" options={{ title: 'Guarded exit' }} />
      <Stack.Screen name="result/[signature]" options={{ title: 'Result' }} />
      <Stack.Screen name="expo-sharing" options={{ title: 'Guarded' }} />
    </Stack>
  )
}
