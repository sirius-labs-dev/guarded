/**
 * The app's colours for code that cannot read CSS: SVG and the navigator. `src/global.css` holds
 * the same values under the same names, and `tests/design-tokens.test.ts` keeps the two equal.
 */
export const palette = {
  background: '#0B100E',
  border: '#2A2F2C',
  /** Refused. */
  danger: '#F0563A',
  faint: '#78817B',
  foreground: '#EDE8DC',
  muted: '#9BA39D',
  /** Passed. */
  success: '#35C28F',
  surface: '#121916',
  /** Unknown, or worth a second look. */
  warning: '#D9A441',
} as const

export type PaletteColor = keyof typeof palette

/** The font files loaded at start (`src/app/_layout.tsx`), by the name each is registered under. */
export const fonts = {
  data: 'IBMPlexMono_400Regular',
  dataMedium: 'IBMPlexMono_500Medium',
  ui: 'IBMPlexSans_400Regular',
  uiMedium: 'IBMPlexSans_500Medium',
  verdict: 'Spectral_500Medium',
} as const
