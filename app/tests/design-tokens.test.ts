import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { fonts, palette } from '../src/features/shell/util/palette'

const css = readFileSync(new URL('../src/global.css', import.meta.url), 'utf8')

/** The value of a CSS variable inside the dark theme block. */
function cssVariable(name: string) {
  const dark = css.slice(css.indexOf('@variant dark'))
  const match = new RegExp(`--${name}:\\s*([^;]+);`).exec(dark)
  return match?.[1].trim().toLowerCase()
}

test('every colour in the palette is the same in global.css', () => {
  for (const [name, hex] of Object.entries(palette)) {
    assert.equal(cssVariable(name), hex.toLowerCase(), `--${name}`)
  }
})

test('every font the code names is declared in global.css', () => {
  for (const family of Object.values(fonts)) {
    assert.ok(css.includes(`'${family}'`), family)
  }
})

test('the palette keeps text readable on the page', () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => {
      const channel = parseInt(hex.slice(at, at + 2), 16) / 255
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const contrast = (a: string, b: string) => {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (high + 0.05) / (low + 0.05)
  }
  // WCAG AA for normal text is 4.5.
  for (const name of ['foreground', 'muted', 'faint', 'danger', 'success', 'warning'] as const) {
    const ratio = contrast(palette[name], palette.background)
    assert.ok(ratio >= 4.5, `${name} on background is ${ratio.toFixed(2)}`)
  }
})
