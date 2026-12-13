import { useEffect, useMemo } from 'react'
import { View } from 'react-native'
import Animated, {
  Easing,
  Keyframe,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, Ellipse, G, Path, Rect, Text as SvgText } from 'react-native-svg'
import { scheduleOnRN } from 'react-native-worklets'

import { fonts, palette } from '@/features/shell/util/palette'

/**
 * passed, refused: what the chain did with a trade.
 * would-pass, would-stop, unsure, unmeasured: what a report concludes before anything is sent.
 */
export type SealKind = 'passed' | 'refused' | 'unmeasured' | 'unsure' | 'would-pass' | 'would-stop'

type Glyph = 'check' | 'dash' | 'lock' | 'question'

const SEAL: Record<SealKind, { color: string; glyph: Glyph; label: string; legend: string }> = {
  passed: {
    color: palette.success,
    glyph: 'check',
    label: 'Seal: checked on-chain by the guard program',
    legend: 'CHECKED ON-CHAIN · GUARD PROGRAM · ',
  },
  refused: {
    color: palette.danger,
    glyph: 'lock',
    label: 'Seal: refused on-chain by the guard program',
    legend: 'REFUSED ON-CHAIN · GUARD PROGRAM · ',
  },
  unmeasured: {
    color: palette.muted,
    glyph: 'dash',
    label: 'Seal: there is nothing for the guard to measure',
    legend: 'NOTHING TO MEASURE · RISK REPORT · ',
  },
  unsure: {
    color: palette.warning,
    glyph: 'question',
    label: 'Seal: not every rule could be checked',
    legend: 'NOT FULLY CHECKED · RISK REPORT · ',
  },
  'would-pass': {
    color: palette.success,
    glyph: 'check',
    label: 'Seal: passes your rules',
    legend: 'PASSES YOUR RULES · RISK REPORT · ',
  },
  'would-stop': {
    color: palette.danger,
    glyph: 'lock',
    label: 'Seal: fails your rules',
    legend: 'FAILS YOUR RULES · RISK REPORT · ',
  },
}

// Drawn on a 160 × 160 grid.
const BOX = 160
const CENTER = BOX / 2
const LEGEND_RADIUS = 58.5
// The seal sits as a hand would leave it: a little off straight. A stamped seal turns into that
// angle as it lands (the arrival's own rotation is measured from it).
const TILT = '-8deg'
const LINES = [0, 20, 40, 60, 80, 100, 120, 140, 160]
const CHECK = 'M71.5 80.5l6 6 11.5-12.5'
const CHECK_LENGTH = 26
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1)

// The screen itself slides in first; the seal comes down once it has arrived.
const AFTER_SCREEN_MS = 380
export const SEAL_LANDS_MS = AFTER_SCREEN_MS + 260
const SETTLE_MS = 220

const AnimatedPath = Animated.createAnimatedComponent(Path)

/**
 * The mark of a decision. It appears only where the app states a verdict: a refused trade,
 * a completed one, a report's conclusion. Nowhere else.
 *
 * `entrance`: a trade's result is stamped (it comes down and stops); a report's conclusion
 * only settles into place, because nothing has happened yet.
 * `onLanded` runs once, when the seal has come to rest (at once when motion is reduced).
 */
export function GuardUiSeal({
  entrance = 'stamp',
  kind,
  onLanded,
  size = 156,
}: {
  entrance?: 'settle' | 'stamp'
  kind: SealKind
  onLanded?: () => void
  size?: number
}) {
  const { color, glyph, label, legend } = SEAL[kind]
  const reducedMotion = useReducedMotion()
  const glyphs = [...legend]
  // The first two words are centred on the top of the ring; the rest runs on around it.
  const firstPhrase = legend.indexOf(' ·')
  const step = 360 / glyphs.length
  const startAngle = (-(firstPhrase - 1) / 2) * step
  const landsAt = entrance === 'stamp' ? SEAL_LANDS_MS : SETTLE_MS

  const arrival = useMemo(
    () => {
      if (reducedMotion) {
        return undefined
      }
      const keyframe =
        entrance === 'stamp'
          ? // It comes down from just above the page and stops. Short, and it never bounces.
            new Keyframe({
              0: { opacity: 0, transform: [{ scale: 1.3 }, { rotate: '6deg' }] },
              45: { opacity: 1, transform: [{ scale: 1.12 }, { rotate: '3deg' }] },
              100: { easing: EASE_OUT, opacity: 1, transform: [{ scale: 1 }, { rotate: '0deg' }] },
            })
              .delay(AFTER_SCREEN_MS)
              .duration(SEAL_LANDS_MS - AFTER_SCREEN_MS)
          : new Keyframe({
              0: { opacity: 0, transform: [{ scale: 1.06 }] },
              100: { easing: EASE_OUT, opacity: 1, transform: [{ scale: 1 }] },
            }).duration(SETTLE_MS)
      return keyframe.withCallback((finished) => {
        'worklet'
        if (finished && onLanded) {
          scheduleOnRN(onLanded)
        }
      })
    },
    // Built once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  // A check is drawn as the seal comes to rest: the one moment of the mark that moves on its own.
  const drawn = useSharedValue(reducedMotion || glyph !== 'check' ? 1 : 0)
  const checkProps = useAnimatedProps(() => ({ strokeDashoffset: CHECK_LENGTH * (1 - drawn.get()) }))

  useEffect(() => {
    if (reducedMotion) {
      onLanded?.()
    } else if (glyph === 'check') {
      drawn.set(withDelay(landsAt - 60, withTiming(1, { duration: 260, easing: EASE_OUT })))
    }
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    // The arrival moves the outer view; the tilt belongs to the inner one. One view cannot hold both:
    // an entering animation takes over the transform of the view it is on.
    <Animated.View entering={arrival} style={{ height: size, width: size }}>
      <View
        accessibilityLabel={label}
        accessibilityRole="image"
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
            {glyph === 'lock' ? (
              <G strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75}>
                <Rect height={13} rx={2.5} width={18} x={71} y={78.5} />
                <Path d="M75 78.5v-4.5a5 5 0 0 1 10 0v4.5" />
                <Circle cx={CENTER} cy={85} fill={color} r={1.1} />
              </G>
            ) : glyph === 'check' ? (
              <AnimatedPath
                animatedProps={checkProps}
                d={CHECK}
                strokeDasharray={CHECK_LENGTH}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
              />
            ) : glyph === 'question' ? (
              <G strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.9}>
                <Path d="M75.4 75.6a4.7 4.7 0 1 1 6.9 4.2c-1.5.9-2.3 1.9-2.3 3.4v.6" />
                <Circle cx={CENTER} cy={88.4} fill={color} r={1.1} />
              </G>
            ) : (
              <Path d="M73 80h14" strokeLinecap="round" strokeWidth={2} />
            )}
          </G>
          {/* Each letter is placed on the ring by its angle, so the legend closes exactly. */}
          {glyphs.map((character, index) =>
            character === ' ' ? null : (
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
                {character}
              </SvgText>
            ),
          )}
        </Svg>
      </View>
    </Animated.View>
  )
}
