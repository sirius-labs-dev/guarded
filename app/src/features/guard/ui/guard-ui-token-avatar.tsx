import { useState } from 'react'
import { Image, Text, View } from 'react-native'

import { fonts } from '@/features/shell/util/palette'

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
    <View className="items-center justify-center bg-surface-tertiary" style={style}>
      {/* Sized with the circle, so it is the one text outside the type scale. */}
      <Text className="text-muted" style={{ fontFamily: fonts.uiMedium, fontSize: size * 0.4 }}>
        {(symbol ?? '?').slice(0, 1).toUpperCase()}
      </Text>
    </View>
  )
}
