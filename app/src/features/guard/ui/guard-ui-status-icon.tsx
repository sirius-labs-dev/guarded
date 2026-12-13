import Ionicons from '@expo/vector-icons/Ionicons'
import type { ComponentProps } from 'react'

import type { RuleStatus } from '@/features/guard/util/evaluate-rules'

export const STATUS_COLOR: Record<RuleStatus, string> = {
  fail: '#DC2626',
  later: '#208AEF',
  pass: '#059669',
  unknown: '#D97706',
}

const ICON: Record<RuleStatus, ComponentProps<typeof Ionicons>['name']> = {
  fail: 'close-circle',
  later: 'time',
  pass: 'checkmark-circle',
  unknown: 'help-circle',
}

const LABEL: Record<RuleStatus, string> = {
  fail: 'Fails',
  later: 'Checked when you buy',
  pass: 'Passes',
  unknown: 'Unknown',
}

export function GuardUiStatusIcon({ size = 24, status }: { size?: number; status: RuleStatus }) {
  return <Ionicons accessibilityLabel={LABEL[status]} color={STATUS_COLOR[status]} name={ICON[status]} size={size} />
}
