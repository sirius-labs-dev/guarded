import Ionicons from '@expo/vector-icons/Ionicons'
import { cn } from 'heroui-native/utils'
import { type ComponentProps, useState } from 'react'
import { Pressable, Text } from 'react-native'
import Animated, { cubicBezier } from 'react-native-reanimated'

import { palette } from '@/features/shell/util/palette'

const EASE_OUT = cubicBezier(0.23, 1, 0.32, 1)

/**
 * The app's button. `primary` is the one main action of a screen (bone on ink);
 * `secondary` is every other action (an outline).
 */
export function ShellUiButton({
  accessibilityLabel,
  compact = false,
  disabled = false,
  grow = false,
  icon,
  label,
  onPress,
  variant = 'secondary',
}: {
  accessibilityLabel?: string
  /** A smaller button, for an action that sits in a row beside something else. */
  compact?: boolean
  disabled?: boolean
  /** Take an equal share of a row. */
  grow?: boolean
  icon?: ComponentProps<typeof Ionicons>['name']
  label: string
  onPress: () => void
  variant?: 'primary' | 'secondary'
}) {
  const [pressed, setPressed] = useState(false)
  const primary = variant === 'primary'

  return (
    <Animated.View
      style={{
        flex: grow ? 1 : undefined,
        transform: [{ scale: pressed ? 0.97 : 1 }],
        transitionDuration: 120,
        transitionProperty: 'transform',
        transitionTimingFunction: EASE_OUT,
      }}
    >
      <Pressable
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        className={cn(
          'flex-row items-center justify-center gap-2 rounded-lg',
          compact ? 'min-h-9 px-3 py-1.5' : 'min-h-12 px-4 py-3',
          primary ? 'bg-accent' : 'border border-separator',
          disabled && 'opacity-50',
        )}
        disabled={disabled}
        onPress={onPress}
        onPressIn={() => setPressed(true)}
        hitSlop={compact ? 6 : undefined}
        onPressOut={() => setPressed(false)}
        pressRetentionOffset={12}
      >
        {icon ? <Ionicons color={primary ? palette.background : palette.foreground} name={icon} size={18} /> : null}
        <Text
          className={cn(
            'font-ui-medium text-center',
            compact ? 'text-[13px] leading-[19px]' : 'text-[15px] leading-[22px]',
            primary ? 'text-accent-foreground' : 'text-foreground',
          )}
        >
          {label}
        </Text>
      </Pressable>
    </Animated.View>
  )
}
