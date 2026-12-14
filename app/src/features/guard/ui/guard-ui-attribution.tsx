import { Linking, Pressable } from 'react-native'

import { COINGECKO_URL } from '@/features/core/config'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'

/** Shown wherever CoinGecko data is on screen. */
export function GuardUiAttribution({ text = 'Powered by CoinGecko API' }: { text?: string }) {
  return (
    <Pressable accessibilityRole="link" hitSlop={8} onPress={() => void Linking.openURL(COINGECKO_URL)}>
      <ShellUiText className="underline" tone="faint" variant="small">
        {text}
      </ShellUiText>
    </Pressable>
  )
}
