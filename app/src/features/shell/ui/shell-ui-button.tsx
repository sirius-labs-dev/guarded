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
        accessibilityLabel={accessibilityLabel ?? label}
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
        {/*
          One text that fills the button, with the icon inside it. A label in a box of exactly its own
          width can lose its last word to a second line on Android when the screen is laid out again.
        */}
        <Text
          className={cn(
            'font-ui-medium text-center',
            compact ? 'text-[13px] leading-[19px]' : 'flex-1 text-[15px] leading-[22px]',
            primary ? 'text-accent-foreground' : 'text-foreground',
          )}
        >
          {icon ? (
            <>
              <Ionicons
                color={primary ? palette.background : palette.foreground}
                name={icon}
                size={compact ? 15 : 17}
              />
              {'  '}
            </>
          ) : null}
          {label}
        </Text>
      </Pressable>
    </Animated.View>
  )
}
