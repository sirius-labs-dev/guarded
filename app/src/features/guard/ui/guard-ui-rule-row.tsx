import { View } from 'react-native'

import { GuardUiSource } from '@/features/guard/ui/guard-ui-source'
import { GuardUiStatusIcon, STATUS_TONE } from '@/features/guard/ui/guard-ui-status-icon'
import type { RuleResult } from '@/features/guard/util/evaluate-rules'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'

const WORD = { fail: 'Fails', later: 'At buy', pass: 'Passes', unknown: 'Unknown' } as const

/** One rule: passed or failed, why, and where the guard gets the figure from. */
export function GuardUiRuleRow({ rule }: { rule: RuleResult }) {
  return (
    <View className="flex-row gap-3 py-3.5">
      <View className="pt-0.5">
        <GuardUiStatusIcon status={rule.status} />
      </View>
      <View className="flex-1 gap-1.5">
        <View className="flex-row items-center gap-2.5">
          <ShellUiText className="font-ui-medium shrink">{rule.title}</ShellUiText>
          <GuardUiSource from={rule.checkedFrom} />
          <ShellUiText className="flex-1 text-right" tone={STATUS_TONE[rule.status]} variant="label">
            {WORD[rule.status]}
          </ShellUiText>
        </View>
        <ShellUiText variant="small">{rule.text}</ShellUiText>
      </View>
    </View>
  )
}
