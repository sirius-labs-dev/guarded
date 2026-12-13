import * as SystemUI from 'expo-system-ui'
import { useEffect } from 'react'
import { Uniwind, useUniwind } from 'uniwind'

import { fonts, palette } from '@/features/shell/util/palette'

export type Theme = 'dark' | 'light' | 'system'
export type ThemeOption = { label: string; name: Theme }

// The app is designed for the dark theme (src/global.css). The light values are the template's.
const TINT_LIGHT = '#208AEF'
const BG_LIGHT = '#FFFFFF'
const FG_LIGHT = '#111827'
const MUTED_LIGHT = '#6B7280'

const themes: ThemeOption[] = [
  { label: 'Dark', name: 'dark' },
  { label: 'Light', name: 'light' },
  { label: 'System', name: 'system' },
]

export interface UseThemeResult {
  activeTheme: Theme
  backgroundColor: string
  foregroundColor: string
  iconColor: { default: string; selected: string }
  indicatorColor: string
  isDark: boolean
  isLight: boolean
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
  theme: 'dark' | 'light'
  themes: ThemeOption[]
  tintColor: string
}

export function setTheme(theme: Theme) {
  Uniwind.setTheme(theme)
}

export function useTheme(): UseThemeResult {
  const { hasAdaptiveThemes, theme } = useUniwind()
  const isDark = theme === 'dark'
  const isLight = theme === 'light'
  const backgroundColor = isLight ? BG_LIGHT : palette.background
  const foregroundColor = isLight ? FG_LIGHT : palette.foreground
  const mutedColor = isLight ? MUTED_LIGHT : palette.faint
  // No brand colour on ink: what is selected is bone, the rest is faint.
  const tintColor = isLight ? TINT_LIGHT : palette.foreground

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(backgroundColor).catch(() => undefined)
  }, [backgroundColor])

  return {
    activeTheme: hasAdaptiveThemes ? 'system' : theme,
    backgroundColor,
    foregroundColor,
    iconColor: { default: mutedColor, selected: tintColor },
    indicatorColor: isLight ? '#E6F4FE' : palette.surface,
    isDark,
    isLight,
    mutedColor,
    navigationHeaderOptions: {
      headerBackButtonDisplayMode: 'minimal',
      headerShadowVisible: false,
      headerStyle: { backgroundColor },
      headerTitleAlign: 'left',
      headerTintColor: tintColor,
      headerTitleStyle: { color: foregroundColor, fontFamily: fonts.uiMedium, fontSize: 18 },
    },
    theme,
    themes,
    tintColor,
  }
}
