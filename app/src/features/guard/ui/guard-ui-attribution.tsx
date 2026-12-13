import { Linking, Pressable, Text } from 'react-native'

import { COINGECKO_URL } from '@/features/core/config'

/** Shown wherever CoinGecko data is on screen. */
export function GuardUiAttribution({ text = 'Data by CoinGecko API' }: { text?: string }) {
  return (
    <Pressable accessibilityRole="link" hitSlop={8} onPress={() => void Linking.openURL(COINGECKO_URL)}>
      <Text className="text-center text-sm text-neutral-500 underline dark:text-neutral-400">{text}</Text>
    </Pressable>
  )
}
