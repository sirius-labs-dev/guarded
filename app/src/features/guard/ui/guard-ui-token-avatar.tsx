import { useState } from 'react'
import { Image, Text, View } from 'react-native'

export function GuardUiTokenAvatar({
  imageUrl,
  size = 48,
  symbol,
}: {
  imageUrl: string | null
  size?: number
  symbol: string | null
}) {
  const [failed, setFailed] = useState(false)
  const style = { borderRadius: size / 2, height: size, width: size }

  if (imageUrl && !failed) {
    return (
      <Image
        accessibilityIgnoresInvertColors
        onError={() => setFailed(true)}
        source={{ uri: imageUrl }}
        style={style}
      />
    )
  }
  return (
    <View className="items-center justify-center bg-neutral-200 dark:bg-neutral-800" style={style}>
      <Text className="font-bold text-neutral-600 dark:text-neutral-300" style={{ fontSize: size * 0.4 }}>
        {(symbol ?? '?').slice(0, 1).toUpperCase()}
      </Text>
    </View>
  )
}
