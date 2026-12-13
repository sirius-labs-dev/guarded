import { View } from 'react-native'

import { ShellUiText, type ShellUiTextTone } from '@/features/shell/ui/shell-ui-text'

// Longer than this and a figure no longer fits beside its label on a phone.
const FITS_BESIDE_LABEL = 28

/**
 * One labelled figure: the label in the interface's voice, the figure in the data's.
 * A long figure goes under its label; wrapped against the right edge it reads as a ragged block.
 */
export function GuardUiFact({ label, tone, value }: { label: string; tone?: ShellUiTextTone; value: string }) {
  if (value.length > FITS_BESIDE_LABEL) {
    return (
      <View className="gap-0.5">
        <ShellUiText variant="small">{label}</ShellUiText>
        <ShellUiText selectable tone={tone} variant="data">
          {value}
        </ShellUiText>
      </View>
    )
  }

  return (
    <View className="flex-row items-baseline justify-between gap-4">
      <ShellUiText variant="small">{label}</ShellUiText>
      <ShellUiText className="flex-1 text-right" selectable tone={tone} variant="data">
        {value}
      </ShellUiText>
    </View>
  )
}
