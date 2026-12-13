import Ionicons from '@expo/vector-icons/Ionicons'
import type { ComponentProps, ReactNode } from 'react'
import { View } from 'react-native'

import { ShellUiText } from '@/features/shell/ui/shell-ui-text'
import { palette } from '@/features/shell/util/palette'

const COLOR = {
  danger: palette.danger,
  faint: palette.faint,
  success: palette.success,
  warning: palette.warning,
} as const

const ICON: Record<keyof typeof COLOR, ComponentProps<typeof Ionicons>['name']> = {
  danger: 'alert-circle-outline',
  faint: 'information-circle-outline',
  success: 'checkmark-circle-outline',
  warning: 'alert-circle-outline',
}

/**
 * A sentence that explains or warns, beside a small icon. No box: it sits in the page.
 * The tone colours the icon only; `title` puts the point in one line above the rest.
 */
export function ShellUiNote({
  children,
  icon,
  title,
  tone = 'faint',
}: {
  children?: ReactNode
  icon?: ComponentProps<typeof Ionicons>['name']
  title?: string
  tone?: keyof typeof COLOR
}) {
  return (
    <View className="flex-row gap-3">
      <Ionicons color={COLOR[tone]} name={icon ?? ICON[tone]} size={18} style={{ marginTop: 1 }} />
      <View className="flex-1 gap-1">
        {title ? <ShellUiText className="font-ui-medium">{title}</ShellUiText> : null}
        {children ? <ShellUiText variant="small">{children}</ShellUiText> : null}
      </View>
    </View>
  )
}
