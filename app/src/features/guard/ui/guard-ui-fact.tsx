import { View } from 'react-native'

import { ShellUiText, type ShellUiTextTone } from '@/features/shell/ui/shell-ui-text'

/** One labelled figure: the label in the interface's voice, the figure in the data's. */
export function GuardUiFact({ label, tone, value }: { label: string; tone?: ShellUiTextTone; value: string }) {
  return (
    <View className="flex-row justify-between gap-4">
      <ShellUiText variant="small">{label}</ShellUiText>
      <ShellUiText className="flex-1 text-right" selectable tone={tone} variant="data">
        {value}
      </ShellUiText>
    </View>
  )
}
