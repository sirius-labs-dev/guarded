import { View } from 'react-native'

import { GuardUiSeal, type SealKind } from '@/features/guard/ui/guard-ui-seal'
import type { Evaluation } from '@/features/guard/util/evaluate-rules'
import { ShellUiText, type ShellUiTextTone } from '@/features/shell/ui/shell-ui-text'

type Look = { label: string; seal: SealKind; title: string; tone: ShellUiTextTone }

const LOOK: Record<Evaluation['verdict'], Look> = {
  block: { label: 'Your rules say no', seal: 'would-stop', title: 'The guard would stop this buy', tone: 'danger' },
  pass: { label: 'Your rules say yes', seal: 'would-pass', title: 'Passes all of your rules', tone: 'success' },
  unsure: {
    label: 'Your rules cannot say yet',
    seal: 'unsure',
    title: 'Not everything could be checked yet',
    tone: 'warning',
  },
}

const UNGUARDABLE: Look = {
  label: 'Outside the guard',
  seal: 'unmeasured',
  title: 'This token cannot be bought through the guard',
  tone: 'muted',
}

/** The answer at a glance: what would happen to a guarded buy of this token right now. */
export function GuardUiVerdictBanner({ evaluation, guardable }: { evaluation: Evaluation; guardable: boolean }) {
  const look = guardable ? LOOK[evaluation.verdict] : UNGUARDABLE
  const checked = evaluation.rules.filter((rule) => rule.status !== 'later').length
  const detail = !guardable
    ? 'It has no SOL pool that CoinGecko indexes, so there is nothing for the guard to measure.'
    : evaluation.verdict === 'block'
      ? `${evaluation.failed} of your ${checked} rules ${evaluation.failed === 1 ? 'fails' : 'fail'}. On-chain, the whole transaction would be undone.`
      : evaluation.verdict === 'unsure'
        ? `No rule fails, but ${evaluation.unknown} could not be read. The guard reads ${evaluation.unknown === 1 ? 'it' : 'them'} on-chain when you buy.`
        : `All ${checked} rules pass now. They are checked again on-chain, inside the transaction, when you buy.`

  return (
    <View accessibilityRole="summary" className="gap-4">
      <View className="flex-row items-center gap-4">
        {/* The key makes a changed conclusion arrive as a new seal. */}
        <GuardUiSeal entrance="settle" key={look.seal} kind={look.seal} size={124} />
        <View className="flex-1 gap-2">
          <ShellUiText tone={look.tone} variant="label">
            {look.label}
          </ShellUiText>
          <ShellUiText variant="verdict">{look.title}</ShellUiText>
        </View>
      </View>
      <ShellUiText tone="muted">{detail}</ShellUiText>
    </View>
  )
}
