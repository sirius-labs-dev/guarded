import { ActivityIndicator, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useBackendWaking } from '@/features/guard/data-access/backend'

/**
 * Shown over every screen while the backend takes long to answer. Its free host sleeps
 * when nobody uses it, so the first request afterwards waits for it to start again.
 */
export function GuardUiServerNotice() {
  const waking = useBackendWaking()
  const insets = useSafeAreaInsets()
  if (!waking) {
    return null
  }

  return (
    <View
      accessibilityLiveRegion="polite"
      pointerEvents="none"
      style={{ bottom: insets.bottom + 64, left: 16, position: 'absolute', right: 16 }}
    >
      <View className="flex-row items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950">
        <ActivityIndicator color="#B45309" />
        <Text className="flex-1 text-sm leading-5 text-amber-900 dark:text-amber-100">
          Waking the server. Guarded&apos;s backend sleeps when nobody uses it; the first answer can take up to a
          minute.
        </Text>
      </View>
    </View>
  )
}
