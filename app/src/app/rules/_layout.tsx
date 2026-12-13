import { Stack } from 'expo-router/stack'

import { useTheme } from '@/features/shell/data-access/use-theme'

export default function RulesLayout() {
  const { navigationHeaderOptions } = useTheme()

  return (
    <Stack screenOptions={{ gestureEnabled: true, ...navigationHeaderOptions }}>
      <Stack.Screen name="index" options={{ title: 'Your rules' }} />
    </Stack>
  )
}
