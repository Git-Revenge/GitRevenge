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

/** An rgba() wash laid over a #rrggbb ground, as a #rrggbb colour. */
function over(wash: string, ground: string): string {
  const m = /rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)/.exec(wash)
  if (!m) throw new Error(`not a wash: ${wash}`)
  const a = Number(m[4])
  const mix = [1, 3, 5].map((i, k) => Math.round(Number(m[k + 1]) * a + parseInt(ground.slice(i, i + 2), 16) * (1 - a)))
  return '#' + mix.map((c) => c.toString(16).padStart(2, '0')).join('')
}

const base = values(styles, ':root')
const light = { ...base, ...values(styles, ":root, :root[data-theme='light']") }
const dark = { ...light, ...values(styles, ":root[data-theme='dark'], .block-ground") }
const block = { ...dark, ...values(styles, '.block-ground') }
const blockDark = { ...block, ...values(styles, ":root[data-theme='dark'] .block-ground") }

/** A theme besides Ink (#1148): its blocks over Ink's, as style.css layers them. */
function themed(id: string) {
  const all = values(styles, `:root[data-ui-theme='${id}']`)
  const l = { ...light, ...all, ...values(styles, `:root[data-ui-theme='${id}'][data-theme='light']`) }
  const d = { ...dark, ...all, ...values(styles, `:root[data-ui-theme='${id}'][data-theme='dark']`) }
  const b = { ...l, ...values(styles, `:root[data-ui-theme='${id}'] .block-ground`) }
  const bd = { ...b, ...values(styles, `:root[data-ui-theme='${id}'][data-theme='dark'] .block-ground`) }
  return { light: l, dark: d, block: b, blockDark: bd }
}
const corporate = themed('corporate')
const phosphor = themed('phosphor')
const contrast7 = themed('contrast')

const THEMES: Theme[] = [
  { name: 'Ink Paper', tokens: light, floor: 4.5 },
  { name: 'Ink Parchment', tokens: dark, floor: 4.5 },
  // Toasts and an error's details set their text on the block's own ground.
  { name: "Ink's dark block in a light window", tokens: block, floor: 4.5, surfaces: ['--paper'] },
  { name: "Ink's dark block in a dark window", tokens: blockDark, floor: 4.5, surfaces: ['--paper'] },
  { name: 'Corporate Light', tokens: corporate.light, floor: 4.5 },
  { name: 'Corporate Dark', tokens: corporate.dark, floor: 4.5 },
  { name: "Corporate's dark block in a light window", tokens: corporate.block, floor: 4.5, surfaces: ['--paper'] },
  { name: "Corporate's dark block in a dark window", tokens: corporate.blockDark, floor: 4.5, surfaces: ['--paper'] },
  { name: 'Phosphor Printout', tokens: phosphor.light, floor: 4.5 },
  { name: 'Phosphor Terminal', tokens: phosphor.dark, floor: 4.5 },
  { name: "Phosphor's dark block in a light window", tokens: phosphor.block, floor: 4.5, surfaces: ['--paper'] },
  { name: "Phosphor's dark block in a dark window", tokens: phosphor.blockDark, floor: 4.5, surfaces: ['--paper'] },
  // High Contrast holds 7:1, WCAG's AAA level, everywhere (#1150).
  { name: 'High Contrast Light', tokens: contrast7.light, floor: 7 },
  { name: 'High Contrast Dark', tokens: contrast7.dark, floor: 7 },
  { name: "High Contrast's dark block in a light window", tokens: contrast7.block, floor: 7, surfaces: ['--paper'] },
  { name: "High Contrast's dark block in a dark window", tokens: contrast7.blockDark, floor: 7, surfaces: ['--paper'] },
]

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

  // Ink's faint, success and link text fell short on its raised and deep surfaces, and links on
  // the dark block in a light window, until #1146 lifted them.
  for (const theme of THEMES) {
    it(`${theme.name}: text holds ${theme.floor}:1 on every surface`, () => {
      expect(misses(theme)).toEqual([])
    })
  }

  // The help mark (#1366) is drawn in --accent-b, on any row: picked, hovered or neither.
  for (const theme of THEMES.filter((t) => !t.surfaces)) {
    it(`${theme.name}: the help mark holds 3:1 on a row, picked or hovered`, () => {
      const ground = colour(theme.tokens, '--paper')
      const grounds = [ground, over(theme.tokens['--selected'], ground), over(theme.tokens['--wash-hover'], ground), over(theme.tokens['--wash-hover'], over(theme.tokens['--selected'], ground))]
      const low = grounds.map((g) => contrast(colour(theme.tokens, '--accent-b'), g)).filter((r) => r < 3)
      expect(low).toEqual([])
    })
  }

  for (const theme of THEMES.filter((t) => !t.surfaces)) {
    it(`${theme.name}: graph lanes hold 3:1 on the ground`, () => {
      const low = LANES.filter((l) => contrast(colour(theme.tokens, l), colour(theme.tokens, '--paper')) < 3)
      expect(low).toEqual([])
    })
  }
})

// Every colour Ink's windows set, each theme's version sets, so none of Ink's shows through (#1148).
describe('the themes besides Ink', () => {
  const inkLight = Object.keys(values(styles, ":root, :root[data-theme='light']"))
  const inkDark = Object.keys(values(styles, ":root[data-theme='dark'], .block-ground"))
  for (const id of ['corporate', 'phosphor', 'contrast']) {
    const all = Object.keys(values(styles, `:root[data-ui-theme='${id}']`))
    const own = (sel: string) => [...all, ...Object.keys(values(styles, sel))]
    it(`${id} sets every colour Ink's light window does`, () => {
      const l = own(`:root[data-ui-theme='${id}'][data-theme='light']`)
      expect(inkLight.filter((t) => !l.includes(t))).toEqual([])
    })
    it(`${id} sets every colour Ink's dark window does`, () => {
      const d = own(`:root[data-ui-theme='${id}'][data-theme='dark']`)
      expect(inkDark.filter((t) => !d.includes(t))).toEqual([])
    })
    it(`${id}'s dark block sets every text colour Ink's dark window does`, () => {
      const b = Object.keys(values(styles, `:root[data-ui-theme='${id}'] .block-ground`))
      expect(TEXT.filter((t) => !b.includes(t))).toEqual([])
    })
  }
})

// Components reach Ink's motifs and fills only through the theme's tokens (#1145), so a theme
// can turn them off or recolour them in one place.
const components = import.meta.glob('./**/*.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

// Reduced motion is one switch, data-less-motion on the root, which motion.ts sets for the system's
// setting and for High Contrast (#1163). A media query of its own would miss High Contrast.
const sheets = { ...components, '../style.css': styles }
describe('less motion', () => {
  for (const [file, source] of Object.entries(sheets)) {
    it(`${file} keys reduced motion on data-less-motion, not the media query`, () => {
      expect(source.includes('prefers-reduced-motion')).toBe(false)
    })
  }
})

describe('the motif switches', () => {
  // InkFilters.svelte is where the filters are drawn.
  for (const [file, source] of Object.entries(components).filter(([f]) => !f.endsWith('/InkFilters.svelte'))) {
    it(`${file} uses no raw ink or watercolour filter`, () => {
      const found = [...source.matchAll(/var\(--ink-(?:rose|teal|plum|sepia|ochre)[\w-]*\)|var\(--ink-\{|url\(#(?:wc-edge|wc-bleed|ink-bleed)\)/g)].map((m) => m[0])
      expect(found).toEqual([])
    })
  }
})
