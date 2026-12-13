import { cn } from 'heroui-native/utils'
import { Text, type TextProps } from 'react-native'

/**
 * The type scale: seven named styles, and no other font size in the app.
 * verdict: a statement by the app or the chain. title: a section. body: reading text.
 * small: supporting text. label: a short caption above figures. data: a figure or an address.
 * figure: the one figure a screen is about (a price, a balance, an amount).
 */
const VARIANT = {
  body: 'font-ui text-[15px] leading-[22px]',
  data: 'font-data text-[13px] leading-[20px]',
  figure: 'font-data-medium text-[24px] leading-[30px]',
  label: 'font-data-medium text-[11px] leading-[16px] uppercase tracking-[1.6px]',
  small: 'font-ui text-[13px] leading-[19px]',
  title: 'font-ui-medium text-[17px] leading-[24px]',
  verdict: 'font-verdict text-[28px] leading-[34px]',
} as const

const TONE = {
  danger: 'text-danger',
  faint: 'text-faint',
  foreground: 'text-foreground',
  muted: 'text-muted',
  success: 'text-success',
  warning: 'text-warning',
} as const

export type ShellUiTextVariant = keyof typeof VARIANT
export type ShellUiTextTone = keyof typeof TONE

const DEFAULT_TONE: Record<ShellUiTextVariant, ShellUiTextTone> = {
  body: 'foreground',
  data: 'foreground',
  figure: 'foreground',
  label: 'muted',
  small: 'muted',
  title: 'foreground',
  verdict: 'foreground',
}

export function ShellUiText({
  className,
  tone,
  variant = 'body',
  ...props
}: TextProps & { className?: string; tone?: ShellUiTextTone; variant?: ShellUiTextVariant }) {
  return <Text className={cn(VARIANT[variant], TONE[tone ?? DEFAULT_TONE[variant]], className)} {...props} />
}
