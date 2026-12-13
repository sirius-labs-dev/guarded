import { cn } from 'heroui-native/utils'
import type { ReactNode } from 'react'
import { View } from 'react-native'

import { ShellUiText } from '@/features/shell/ui/shell-ui-text'

/**
 * A block of a screen, set off from the one above by a hairline. Screens are built from
 * these instead of boxes: the page stays one calm surface.
 */
export function ShellUiSection({
  children,
  className,
  first = false,
  label,
}: {
  children: ReactNode
  className?: string
  /** The first block of a screen has nothing above it to be set off from. */
  first?: boolean
  label?: string
}) {
  return (
    <View className={cn('gap-3', first ? undefined : 'border-t border-border pt-5', className)}>
      {label ? <ShellUiText variant="label">{label}</ShellUiText> : null}
      {children}
    </View>
  )
}
