import { cn } from 'heroui-native/utils'
import { Pressable, Text } from 'react-native'

/** One of a few values to pick from. The picked one is filled; the others are outlines. */
export function ShellUiChoice({
  accessibilityLabel,
  disabled = false,
  grow = false,
  label,
  onPress,
  selected,
}: {
  accessibilityLabel?: string
  disabled?: boolean
  /** Take an equal share of a row. */
  grow?: boolean
  label: string
  onPress: () => void
  selected: boolean
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      className={cn(
        'min-h-11 items-center justify-center rounded-lg border px-4 py-2 active:opacity-70',
        grow && 'flex-1',
        selected ? 'border-accent bg-accent' : 'border-separator',
        disabled && 'opacity-50',
      )}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
    >
      <Text
        className={cn(
          'font-data-medium text-[13px] leading-[20px]',
          selected ? 'text-accent-foreground' : 'text-foreground',
        )}
      >
        {label}
      </Text>
    </Pressable>
  )
}
