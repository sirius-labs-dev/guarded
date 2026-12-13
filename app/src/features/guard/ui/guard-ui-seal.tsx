import { useEffect, useMemo } from 'react'
import Animated, { Easing, Keyframe, useReducedMotion } from 'react-native-reanimated'
import Svg, { Circle, Ellipse, G, Path, Rect, Text as SvgText } from 'react-native-svg'
import { scheduleOnRN } from 'react-native-worklets'

import { fonts, palette } from '@/features/shell/util/palette'

export type SealKind = 'passed' | 'refused'

const SEAL: Record<SealKind, { color: string; label: string; legend: string }> = {
  passed: {
    color: palette.success,
    label: 'Seal: checked on-chain by the guard program',
    legend: 'CHECKED ON-CHAIN · GUARD PROGRAM · ',
  },
  refused: {
    color: palette.danger,
    label: 'Seal: refused on-chain by the guard program',
    legend: 'REFUSED ON-CHAIN · GUARD PROGRAM · ',
  },
}

// Drawn on a 160 × 160 grid.
const BOX = 160
const CENTER = BOX / 2
const LEGEND_RADIUS = 58.5
// The seal sits as a hand would leave it: a little off straight.
const TILT = '-8deg'
const LINES = [0, 20, 40, 60, 80, 100, 120, 140, 160]

// The screen itself slides in first; the seal comes down once it has arrived.
const AFTER_SCREEN_MS = 380
export const SEAL_LANDS_MS = AFTER_SCREEN_MS + 260

/**
 * The mark of a decision made on-chain. It appears only where the app states a verdict:
 * a refused trade, a completed one, a report's conclusion. Nowhere else.
 *
 * `onLanded` runs once, when the seal has come to rest (at once when motion is reduced).
 */
export function GuardUiSeal({ kind, onLanded, size = 156 }: { kind: SealKind; onLanded?: () => void; size?: number }) {
  const { color, label, legend } = SEAL[kind]
  const reducedMotion = useReducedMotion()
  const glyphs = [...legend]
  // The first two words are centred on the top of the ring; the rest runs on around it.
  const firstPhrase = legend.indexOf(' ·')
  const step = 360 / glyphs.length
  const startAngle = (-(firstPhrase - 1) / 2) * step

  // It comes down from just above the page and stops. Short, and it never bounces.
  const stamp = useMemo(
    () =>
      reducedMotion
        ? undefined
        : new Keyframe({
            0: { opacity: 0, transform: [{ scale: 1.3 }, { rotate: '-2deg' }] },
            45: { opacity: 1, transform: [{ scale: 1.12 }, { rotate: '-5deg' }] },
            100: {
              easing: Easing.bezier(0.23, 1, 0.32, 1),
              opacity: 1,
              transform: [{ scale: 1 }, { rotate: TILT }],
            },
          })
            .delay(AFTER_SCREEN_MS)
            .duration(SEAL_LANDS_MS - AFTER_SCREEN_MS)
            .withCallback((finished) => {
              'worklet'
              if (finished && onLanded) {
                scheduleOnRN(onLanded)
              }
            }),
    // Built once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  useEffect(() => {
    if (reducedMotion) {
      onLanded?.()
    }
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <Animated.View
      accessibilityLabel={label}
      accessibilityRole="image"
      entering={stamp}
      style={{ height: size, transform: [{ rotate: TILT }], width: size }}
    >
      <Svg height={size} viewBox={`0 0 ${BOX} ${BOX}`} width={size}>
        <G fill="none" stroke={color}>
          <Circle cx={CENTER} cy={CENTER} r={77} strokeWidth={2} />
          <Circle cx={CENTER} cy={CENTER} r={72.5} strokeWidth={0.75} />
          <Circle cx={CENTER} cy={CENTER} r={51} strokeWidth={0.75} />
          <G opacity={0.4} strokeWidth={0.6}>
            {LINES.map((angle) => (
              <Ellipse
                cx={CENTER}
                cy={CENTER}
                key={angle}
                rx={46}
                ry={15}
                transform={`rotate(${angle} ${CENTER} ${CENTER})`}
              />
            ))}
          </G>
          <Circle cx={CENTER} cy={CENTER} fill={palette.background} r={21} strokeWidth={1.25} />
          {kind === 'refused' ? (
            <G strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75}>
              <Rect height={13} rx={2.5} width={18} x={71} y={78.5} />
              <Path d="M75 78.5v-4.5a5 5 0 0 1 10 0v4.5" />
              <Circle cx={CENTER} cy={85} fill={color} r={1.1} />
            </G>
          ) : (
            <Path d="M71.5 80.5l6 6 11.5-12.5" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} />
          )}
        </G>
        {/* Each letter is placed on the ring by its angle, so the legend closes exactly. */}
        {glyphs.map((glyph, index) =>
          glyph === ' ' ? null : (
            <SvgText
              fill={color}
              fontFamily={fonts.dataMedium}
              fontSize={11.5}
              key={index}
              textAnchor="middle"
              transform={`rotate(${startAngle + index * step} ${CENTER} ${CENTER})`}
              x={CENTER}
              y={CENTER - LEGEND_RADIUS}
            >
              {glyph}
            </SvgText>
          ),
        )}
      </Svg>
    </Animated.View>
  )
}
