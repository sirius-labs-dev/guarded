import Ionicons from '@expo/vector-icons/Ionicons'
import type { ComponentProps, ReactNode } from 'react'
import { View } from 'react-native'

import { ShellUiText, type ShellUiTextTone } from '@/features/shell/ui/shell-ui-text'
import { palette } from '@/features/shell/util/palette'

const COLOR = { danger: palette.danger, faint: palette.faint, warning: palette.warning } as const

/** A sentence that explains or warns, beside a small icon. `warning` and `danger` state a problem. */
export function ShellUiNote({
  children,
  icon = 'information-circle-outline',
  tone = 'faint',
}: {
  children: ReactNode
  icon?: ComponentProps<typeof Ionicons>['name']
  tone?: keyof typeof COLOR
}) {
  const textTone: ShellUiTextTone = tone === 'faint' ? 'muted' : 'foreground'
  return (
    <View className="flex-row gap-3">
      <Ionicons color={COLOR[tone]} name={icon} size={18} style={{ marginTop: 1 }} />
      <ShellUiText className="flex-1" tone={textTone} variant="small">
        {children}
      </ShellUiText>
    </View>
  )
}
