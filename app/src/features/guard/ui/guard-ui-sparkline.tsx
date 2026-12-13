import { useState } from 'react'
import { View } from 'react-native'
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg'

import { palette } from '@/features/shell/util/palette'

/**
 * A small price line. `points` are [time, price] pairs, oldest first.
 * It is drawn in the text colour: a price going up or down is not a verdict.
 */
export function GuardUiSparkline({ height = 72, points }: { height?: number; points: [number, number][] }) {
  const [width, setWidth] = useState(0)
  const rising = points.length > 1 && points[points.length - 1][1] >= points[0][1]
  const color = palette.foreground

  let line = ''
  let area = ''
  let last: { x: number; y: number } | null = null
  if (width > 0 && points.length > 1) {
    const prices = points.map((point) => point[1])
    const min = Math.min(...prices)
    const span = Math.max(...prices) - min || 1
    const pad = 5
    // Room on the right for the dot that marks the latest price.
    const x = (index: number) => (index / (points.length - 1)) * (width - pad)
    const y = (price: number) => pad + (1 - (price - min) / span) * (height - 2 * pad)
    line = points
      .map((point, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(point[1]).toFixed(1)}`)
      .join(' ')
    area = `${line} L${(width - pad).toFixed(1)},${height} L0,${height} Z`
    last = { x: x(points.length - 1), y: y(prices[prices.length - 1]) }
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
              <Stop offset="0" stopColor={color} stopOpacity={0.14} />
              <Stop offset="1" stopColor={color} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Path d={area} fill="url(#fill)" />
          <Path d={line} fill="none" stroke={color} strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} />
          {last ? <Circle cx={last.x} cy={last.y} fill={color} r={3} /> : null}
        </Svg>
      ) : null}
    </View>
  )
}
