import Ionicons from '@expo/vector-icons/Ionicons'
import { cn } from 'heroui-native/utils'
import type { ComponentProps } from 'react'
import { Text, View } from 'react-native'

import type { Evaluation } from '@/features/guard/util/evaluate-rules'

type Look = { className: string; icon: ComponentProps<typeof Ionicons>['name']; title: string }

const LOOK: Record<Evaluation['verdict'], Look> = {
  block: { className: 'bg-red-600', icon: 'hand-left', title: 'The guard would stop this buy' },
  pass: { className: 'bg-emerald-600', icon: 'shield-checkmark', title: 'Passes all of your rules' },
  unsure: { className: 'bg-amber-600', icon: 'help-buoy', title: 'Not everything could be checked yet' },
}

/** The answer at a glance: what would happen to a guarded buy of this token right now. */
export function GuardUiVerdictBanner({ evaluation, guardable }: { evaluation: Evaluation; guardable: boolean }) {
  const look: Look = guardable
    ? LOOK[evaluation.verdict]
    : { className: 'bg-neutral-700', icon: 'remove-circle', title: 'This token cannot be bought through the guard' }
  const checked = evaluation.rules.filter((rule) => rule.status !== 'later').length
  const detail = !guardable
    ? 'It has no SOL pool that CoinGecko indexes, so there is nothing for the guard to measure.'
    : evaluation.verdict === 'block'
      ? `${evaluation.failed} of your ${checked} rules ${evaluation.failed === 1 ? 'fails' : 'fail'}. On-chain, the whole transaction would be undone.`
      : evaluation.verdict === 'unsure'
        ? `No rule fails, but ${evaluation.unknown} could not be read. The guard reads ${evaluation.unknown === 1 ? 'it' : 'them'} on-chain when you buy.`
        : `All ${checked} rules pass now. They are checked again on-chain, inside the transaction, when you buy.`

  return (
    <View accessibilityRole="summary" className={cn('gap-2 rounded-3xl p-5', look.className)}>
      <View className="flex-row items-center gap-3">
        <Ionicons color="#FFFFFF" name={look.icon} size={32} />
        <Text className="flex-1 text-2xl font-bold leading-7 text-white">{look.title}</Text>
      </View>
      <Text className="text-base leading-6 text-white/90">{detail}</Text>
    </View>
  )
}
