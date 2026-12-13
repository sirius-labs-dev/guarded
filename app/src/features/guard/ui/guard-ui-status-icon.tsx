import Ionicons from '@expo/vector-icons/Ionicons'
import type { ComponentProps } from 'react'

import type { RuleStatus } from '@/features/guard/util/evaluate-rules'
import type { ShellUiTextTone } from '@/features/shell/ui/shell-ui-text'
import { palette } from '@/features/shell/util/palette'

export const STATUS_COLOR: Record<RuleStatus, string> = {
  fail: palette.danger,
  later: palette.muted,
  pass: palette.success,
  unknown: palette.warning,
}

export const STATUS_TONE: Record<RuleStatus, ShellUiTextTone> = {
  fail: 'danger',
  later: 'muted',
  pass: 'success',
  unknown: 'warning',
}

const ICON: Record<RuleStatus, ComponentProps<typeof Ionicons>['name']> = {
  fail: 'close',
  later: 'time-outline',
  pass: 'checkmark',
  unknown: 'help',
}

const LABEL: Record<RuleStatus, string> = {
  fail: 'Fails',
  later: 'Checked when you buy',
  pass: 'Passes',
  unknown: 'Unknown',
}

export function GuardUiStatusIcon({ size = 18, status }: { size?: number; status: RuleStatus }) {
  return <Ionicons accessibilityLabel={LABEL[status]} color={STATUS_COLOR[status]} name={ICON[status]} size={size} />
}
