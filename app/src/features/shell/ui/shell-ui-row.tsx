import Ionicons from '@expo/vector-icons/Ionicons'
import { cn } from 'heroui-native/utils'
import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'

import { palette } from '@/features/shell/util/palette'

/** A row of a list that opens something: what it is on the left, a chevron on the right. */
export function ShellUiRow({
  accessibilityLabel,
  children,
  first = false,
  leading,
  onPress,
}: {
  accessibilityLabel: string
  children: ReactNode
  /** The first row of a list has no hairline above it. */
  first?: boolean
  leading?: ReactNode
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      className={cn(
        'min-h-12 flex-row items-center gap-3 py-3 active:opacity-60',
        first ? undefined : 'border-t border-border',
      )}
      onPress={onPress}
    >
      {leading}
      <View className="flex-1 gap-0.5">{children}</View>
      <Ionicons color={palette.faint} name="chevron-forward" size={16} />
    </Pressable>
  )
}
