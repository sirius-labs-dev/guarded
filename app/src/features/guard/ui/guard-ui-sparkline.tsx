import { useState } from 'react'
import { View } from 'react-native'
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg'

/** A small price line. `points` are [time, price] pairs, oldest first. */
export function GuardUiSparkline({ height = 64, points }: { height?: number; points: [number, number][] }) {
  const [width, setWidth] = useState(0)
  const rising = points.length > 1 && points[points.length - 1][1] >= points[0][1]
  const color = rising ? '#059669' : '#DC2626'

  let line = ''
  let area = ''
  if (width > 0 && points.length > 1) {
    const prices = points.map((point) => point[1])
    const min = Math.min(...prices)
    const span = Math.max(...prices) - min || 1
    const pad = 3
    const x = (index: number) => (index / (points.length - 1)) * width
    const y = (price: number) => pad + (1 - (price - min) / span) * (height - 2 * pad)
    line = points
      .map((point, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(point[1]).toFixed(1)}`)
      .join(' ')
    area = `${line} L${width},${height} L0,${height} Z`
  }

  return (
    <View
      accessibilityLabel={
        rising ? 'Price chart, rising over the last 24 hours' : 'Price chart, falling over the last 24 hours'
      }
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ height }}
    >
      {line ? (
        <Svg height={height} width={width}>
          <Defs>
            <LinearGradient id="fill" x1="0" x2="0" y1="0" y2="1">
              <Stop offset="0" stopColor={color} stopOpacity={0.25} />
              <Stop offset="1" stopColor={color} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Path d={area} fill="url(#fill)" />
          <Path d={line} fill="none" stroke={color} strokeLinejoin="round" strokeWidth={2} />
        </Svg>
      ) : null}
    </View>
  )
}
