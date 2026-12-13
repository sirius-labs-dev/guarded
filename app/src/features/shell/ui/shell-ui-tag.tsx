import { cn } from 'heroui-native/utils'
import { View } from 'react-native'

import { ShellUiText, type ShellUiTextTone } from '@/features/shell/ui/shell-ui-text'

const BORDER: Partial<Record<ShellUiTextTone, string>> = {
  danger: 'border-danger',
  success: 'border-success',
  warning: 'border-warning',
}

/** A status in a word or two, in an outline. */
export function ShellUiTag({ label, tone = 'muted' }: { label: string; tone?: ShellUiTextTone }) {
  return (
    <View className={cn('self-start rounded-sm border px-1.5 py-px', BORDER[tone] ?? 'border-border')}>
      <ShellUiText tone={tone} variant="label">
        {label}
      </ShellUiText>
    </View>
  )
}
