import { describe, expect, it } from 'vitest'
import { contrast, values } from './cssTokens'

// The window's own colours, theme by theme (#1144): every text token holds 4.5:1 on each surface
// text sits on (the ground, raised panels and deeper wells), text on an accent fill holds it on
// the fill, and graph lanes, which are graphics, hold 3:1 on the ground. The themes are the
// blocks of style.css; the dark block (toasts, an error's details) is checked as a ground too.

const styles = (import.meta.glob('../style.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)['../style.css']

const TEXT = ['--ink', '--ink-soft', '--ink-mute', '--ink-faint', '--link', '--link-hover', '--accent-a', '--accent-b', '--accent-c', '--success', '--warning', '--danger']
const SURFACES = ['--paper', '--paper-warm', '--paper-deep']
const LANES = ['--lane-0', '--lane-1', '--lane-2', '--lane-3', '--lane-4', '--lane-5']

type Theme = { name: string; tokens: Record<string, string>; floor: number; surfaces?: string[] }

/** A token's value as a #rrggbb colour, following var() through the theme. */
function colour(tokens: Record<string, string>, name: string): string {
  let v = tokens[name]
  for (let i = 0; i < 5 && v?.startsWith('var('); i++) v = tokens[/var\((--[\w-]+)\)/.exec(v)![1]]
  if (!/^#[0-9a-f]{6}$/i.test(v ?? '')) throw new Error(`${name} is not a plain colour: ${v}`)
  return v
}

const base = values(styles, ':root')
const light = { ...base, ...values(styles, ":root, :root[data-theme='light']") }
const dark = { ...light, ...values(styles, ":root[data-theme='dark'], .block-ground") }
const block = { ...dark, ...values(styles, '.block-ground') }
const blockDark = { ...block, ...values(styles, ":root[data-theme='dark'] .block-ground") }

const THEMES: Theme[] = [
  { name: 'Ink Paper', tokens: light, floor: 4.5 },
  { name: 'Ink Parchment', tokens: dark, floor: 4.5 },
  // Toasts and an error's details set their text on the block's own ground.
  { name: "Ink's dark block in a light window", tokens: block, floor: 4.5, surfaces: ['--paper'] },
  { name: "Ink's dark block in a dark window", tokens: blockDark, floor: 4.5, surfaces: ['--paper'] },
]

// Known misses, lifted by #1146: Ink's faint, success and link text on its raised and deep
// surfaces, and links on the dark block in a light window. Each entry is theme / token / surface. None may be added.
const ALLOWED = new Set([
  'Ink Paper / --ink-faint / --paper-warm',
  'Ink Paper / --ink-faint / --paper-deep',
  'Ink Paper / --success / --paper-warm',
  'Ink Paper / --success / --paper-deep',
  'Ink Paper / --link / --paper-deep',
  'Ink Parchment / --link / --paper-warm',
  'Ink Parchment / --link / --paper-deep',
  "Ink's dark block in a light window / --link / --paper",
])

/** Every pair in a theme that falls short, as "theme / token / surface: ratio". */
export function misses(theme: Theme): string[] {
  const out: string[] = []
  const t = theme.tokens
  for (const s of theme.surfaces ?? SURFACES)
    for (const k of TEXT) {
      const r = contrast(colour(t, k), colour(t, s))
      if (r < theme.floor) out.push(`${theme.name} / ${k} / ${s}: ${r.toFixed(2)}`)
    }
  const on = contrast(colour(t, '--on-accent'), colour(t, '--accent'))
  if (on < theme.floor) out.push(`${theme.name} / --on-accent / --accent: ${on.toFixed(2)}`)
  return out
}

describe('the window colours', () => {
  it('finds the themes', () => {
    for (const t of THEMES) expect(Object.keys(t.tokens).length).toBeGreaterThan(20)
  })

  for (const theme of THEMES) {
    it(`${theme.name}: text holds ${theme.floor}:1 on every surface`, () => {
      expect(misses(theme).filter((m) => !ALLOWED.has(m.replace(/: [\d.]+$/, '')))).toEqual([])
    })
  }

  it('every allowance is still needed', () => {
    const now = new Set(THEMES.flatMap(misses).map((m) => m.replace(/: [\d.]+$/, '')))
    expect([...ALLOWED].filter((a) => !now.has(a))).toEqual([])
  })

  for (const theme of THEMES.slice(0, 2)) {
    it(`${theme.name}: graph lanes hold 3:1 on the ground`, () => {
      const low = LANES.filter((l) => contrast(colour(theme.tokens, l), colour(theme.tokens, '--paper')) < 3)
      expect(low).toEqual([])
    })
  }
})

// Components reach Ink's motifs and fills only through the theme's tokens (#1145), so a theme
// can turn them off or recolour them in one place.
const components = import.meta.glob('./**/*.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

describe('the motif switches', () => {
  // InkFilters.svelte is where the filters are drawn.
  for (const [file, source] of Object.entries(components).filter(([f]) => !f.endsWith('/InkFilters.svelte'))) {
    it(`${file} uses no raw ink or watercolour filter`, () => {
      const found = [...source.matchAll(/var\(--ink-(?:rose|teal|plum|sepia|ochre)[\w-]*\)|url\(#(?:wc-edge|wc-bleed|ink-bleed)\)/g)].map((m) => m[0])
      expect(found).toEqual([])
    })
  }
})
