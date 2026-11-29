import { describe, expect, it } from 'vitest'

// Every syntax role in every code theme holds 4.5:1 on its ground (#1129), as the app's text
// does. The themes are the blocks of style.css that set --syn-*: the window's, light and dark
// (the Settings sample sits on them), and the code ground's in both windows.

const styles = (import.meta.glob('../style.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)['../style.css']

const ROLES = ['keyword', 'string', 'escape', 'number', 'constant', 'comment', 'function', 'type', 'property', 'variable', 'operator', 'punctuation', 'tag', 'attribute', 'heading', 'invalid']

/** The custom properties the blocks with exactly this selector set, with their values. */
export function values(css: string, selector: string): Record<string, string> {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const plain = (s: string) => s.replace(/\s+/g, ' ').trim()
  const out: Record<string, string> = {}
  for (const m of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (plain(m[1]) !== plain(selector)) continue
    for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[d[1]] = d[2].trim()
  }
  return out
}

/** WCAG contrast between two #rrggbb colours. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe('contrast', () => {
  it('measures as WCAG does', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21)
    expect(contrast('#cb0162', '#faf6ef')).toBeCloseTo(5.2, 1)
  })
})

const light = values(styles, ":root, :root[data-theme='light']")
const dark = values(styles, ":root[data-theme='dark'], .ink-ground")
const ground = values(styles, '.code-ground')
const groundDark = { ...ground, ...values(styles, ":root[data-theme='dark'] .code-ground") }
const THEMES: [string, Record<string, string>][] = [
  ['Ink Paper, the light window', light],
  ['Ink Parchment, the dark window', dark],
  ['Ink Parchment, the code ground in a light window', ground],
  ['Ink Parchment, the code ground in a dark window', groundDark],
]

describe('every syntax role reads on its ground', () => {
  for (const [name, theme] of THEMES) {
    it(`${name} sets all ${ROLES.length} roles`, () => {
      expect(ROLES.filter((r) => !/^#[0-9a-f]{6}$/i.test(theme[`--syn-${r}`] ?? ''))).toEqual([])
    })
    it(`${name} holds 4.5:1 on ${theme['--paper']}`, () => {
      const low = ROLES.filter((r) => contrast(theme[`--syn-${r}`], theme['--paper']) < 4.5).map((r) => `${r} ${contrast(theme[`--syn-${r}`], theme['--paper']).toFixed(2)}`)
      expect(low).toEqual([])
    })
  }
})
