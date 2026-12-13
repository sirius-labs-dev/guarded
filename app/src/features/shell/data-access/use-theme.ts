import * as SystemUI from 'expo-system-ui'
import { useEffect } from 'react'

import { fonts, palette } from '@/features/shell/util/palette'

export interface UseThemeResult {
  backgroundColor: string
  foregroundColor: string
  mutedColor: string
  /** The one header of the app: a plain title on the page's own colour. Every stack spreads it. */
  navigationHeaderOptions: {
    headerBackButtonDisplayMode: 'minimal'
    headerShadowVisible: false
    headerStyle: { backgroundColor: string }
    headerTitleAlign: 'left'
    headerTintColor: string
    headerTitleStyle: { color: string; fontFamily: string; fontSize: number }
  }
  tintColor: string
}

/**
 * The colours the navigators need as plain values. Guarded has one theme, made for a dark
 * screen (src/global.css); there is nothing to switch.
 */
export function useTheme(): UseThemeResult {
  const backgroundColor = palette.background
  const foregroundColor = palette.foreground
  // No brand colour on ink: what is selected is bone, the rest is faint.
  const tintColor = palette.foreground

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(backgroundColor).catch(() => undefined)
  }, [backgroundColor])

  return {
    backgroundColor,
    foregroundColor,
    mutedColor: palette.faint,
    navigationHeaderOptions: {
      headerBackButtonDisplayMode: 'minimal',
      headerShadowVisible: false,
      headerStyle: { backgroundColor },
      headerTitleAlign: 'left',
      headerTintColor: tintColor,
      headerTitleStyle: { color: foregroundColor, fontFamily: fonts.uiMedium, fontSize: 18 },
    },
    tintColor,
  }
}
