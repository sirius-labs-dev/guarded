import { ActivityIndicator, View } from 'react-native'

import { ShellUiText } from '@/features/shell/ui/shell-ui-text'
import { palette } from '@/features/shell/util/palette'

/** What the app is waiting for right now, in words. Stands where the button was. */
export function ShellUiProgress({ text }: { text: string }) {
  return (
    <View className="min-h-12 flex-row items-center gap-3 rounded-lg border border-border px-4 py-3">
      <ActivityIndicator color={palette.foreground} size="small" />
      <ShellUiText accessibilityLiveRegion="polite" className="flex-1">
        {text}
      </ShellUiText>
    </View>
  )
}
