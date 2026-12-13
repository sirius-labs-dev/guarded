import { ActivityIndicator, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useBackendWaking } from '@/features/guard/data-access/backend'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'
import { palette } from '@/features/shell/util/palette'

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
      <View className="flex-row items-center gap-3 rounded-lg border border-separator bg-surface p-4">
        <ActivityIndicator color={palette.foreground} size="small" />
        <ShellUiText className="flex-1" tone="foreground" variant="small">
          Waking the server. Guarded&apos;s backend sleeps when nobody uses it; the first answer can take up to a
          minute.
        </ShellUiText>
      </View>
    </View>
  )
}
