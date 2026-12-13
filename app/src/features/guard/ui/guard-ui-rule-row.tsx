import { Text, View } from 'react-native'

import { GuardUiStatusIcon, STATUS_COLOR } from '@/features/guard/ui/guard-ui-status-icon'
import type { RuleResult } from '@/features/guard/util/evaluate-rules'

const WORD = { fail: 'FAILS', later: 'AT BUY', pass: 'PASSES', unknown: 'UNKNOWN' } as const

/** One rule: passed or failed, why, and where the guard gets the figure from. */
export function GuardUiRuleRow({ rule }: { rule: RuleResult }) {
  return (
    <View className="flex-row gap-3 py-3">
      <View className="pt-0.5">
        <GuardUiStatusIcon status={rule.status} />
      </View>
      <View className="flex-1 gap-1">
        <View className="flex-row items-center justify-between gap-2">
          <Text className="flex-1 text-base font-semibold text-neutral-900 dark:text-white">{rule.title}</Text>
          <Text style={{ color: STATUS_COLOR[rule.status], fontSize: 12, fontWeight: '700', letterSpacing: 0.5 }}>
            {WORD[rule.status]}
          </Text>
        </View>
        <Text className="text-sm leading-5 text-neutral-700 dark:text-neutral-300">{rule.text}</Text>
        <Text className="text-xs text-neutral-500 dark:text-neutral-400">
          {rule.checkedFrom === 'chain'
            ? 'Read from the chain inside the transaction'
            : 'From the signed CoinGecko snapshot'}
        </Text>
      </View>
    </View>
  )
}
