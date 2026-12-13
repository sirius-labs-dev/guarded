import { View } from 'react-native'

import { ShellUiText } from '@/features/shell/ui/shell-ui-text'

export type FigureSource = 'chain' | 'coingecko' | 'measured'

const TEXT: Record<FigureSource, string> = {
  chain: 'On-chain',
  coingecko: 'CoinGecko',
  measured: 'Measured in the swap',
}

const LABEL: Record<FigureSource, string> = {
  chain: 'The guard program reads this from the chain, inside the transaction',
  coingecko: 'From the CoinGecko snapshot signed for this transaction',
  measured: 'Measured by the guard program from your balances, after the swap',
}

/** A small tag saying where a figure comes from. */
export function GuardUiSource({ from }: { from: FigureSource }) {
  return (
    <View accessibilityLabel={LABEL[from]} className="self-start rounded-sm border border-border px-1.5 py-px">
      <ShellUiText tone="faint" variant="label">
        {TEXT[from]}
      </ShellUiText>
    </View>
  )
}
