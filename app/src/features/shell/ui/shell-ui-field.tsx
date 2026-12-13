import { TextInput, type TextInputProps } from 'react-native'

import { palette } from '@/features/shell/util/palette'

/** A one-line text field. What goes in it is data (an address, a link), so it is set as data. */
export function ShellUiField(props: TextInputProps) {
  return (
    <TextInput
      autoCapitalize="none"
      autoCorrect={false}
      className="font-data min-h-12 rounded-lg border border-separator bg-surface px-4 py-3 text-[15px] text-foreground"
      cursorColor={palette.foreground}
      placeholderTextColor={palette.faint}
      selectionColor={palette.muted}
      {...props}
    />
  )
}
