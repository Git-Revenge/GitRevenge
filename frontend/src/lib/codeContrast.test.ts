import { describe, expect, it } from 'vitest'
import { selectors } from '../../scripts/code-themes.mjs'
import { CODE_FAMILIES } from './codeTheme'
import { contrast, values } from './cssTokens'

// Every syntax role in every code theme holds 4.5:1 on its ground (#1129), as the app's text
// does, and on the diff's washes (#1130): an added or removed line, a changed word in it, and the
// conflict tool's sides. The themes are the blocks of style.css that set --syn-*: the window's, light and dark,
// and the code ground's: Ink Parchment in both windows and Ink Paper (#1131), and every version of
// the other families (#1132).

const styles = (import.meta.glob('../style.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)['../style.css']

const ROLES = ['keyword', 'string', 'escape', 'number', 'constant', 'comment', 'function', 'type', 'property', 'variable', 'operator', 'punctuation', 'tag', 'attribute', 'heading', 'invalid']

describe('contrast', () => {
  it('measures as WCAG does', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21)
    expect(contrast('#cb0162', '#faf6ef')).toBeCloseTo(5.2, 1)
  })
})

const base = values(styles, ':root')
const light = { ...base, ...values(styles, ":root, :root[data-theme='light']") }
const dark = { ...base, ...light, ...values(styles, ":root[data-theme='dark'], .block-ground") }
const ground = values(styles, '.code-ground')
const groundDark = { ...ground, ...values(styles, ":root[data-theme='dark'] .code-ground") }
// Ink Paper on the code ground (#1131): following a light window, or always light.
const groundLight = { ...ground, ...values(styles, ":root[data-theme='light']:not([data-code-ground='dark']) .code-ground, :root[data-code-ground='light'] .code-ground") }
const THEMES: [string, Record<string, string>][] = [
  ['Ink Paper, the light window', light],
  ['Ink Parchment, the dark window', dark],
  ['Ink Parchment, the code ground in a light window', ground],
  ['Ink Parchment, the code ground in a dark window', groundDark],
  ['Ink Paper, the code ground', groundLight],
]

// The other families (#1132), each version's block in codeThemes.css, over the code ground's.
const made = (import.meta.glob('../codeThemes.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)['../codeThemes.css']
const MADE = CODE_FAMILIES.filter((f) => f.id).flatMap((f) =>
  (['light', 'dark'] as const)
    .filter((v) => f.versions[v])
    .map((v) => [f.versions[v]!, { ...ground, ...values(made, (selectors(f.id, v) as string[]).join(', ')) }, f.id, v] as const),
)
for (const [name, theme] of MADE) THEMES.push([name, theme])

describe('the other families', () => {
  it('are all there: 20 versions in 11 families, with Phosphor (#1149) and Ink High Contrast Light (#1150)', () => {
    expect(CODE_FAMILIES).toHaveLength(11)
    expect(MADE).toHaveLength(18)
  })
  // Every token Ink's code ground sets, each version sets, so nothing of Ink's shows through.
  const inks = Object.keys(ground)
  for (const [name, , id, v] of MADE) {
    const own = Object.keys(values(made, (selectors(id, v) as string[]).join(', ')))
    it(`${name} sets every token Ink's code ground does`, () => {
      expect(inks.filter((t) => !own.includes(t))).toEqual([])
    })
  }
  // Ink High Contrast holds 9:1, on its ground and every wash, in both versions (#1150).
  for (const version of ['Ink High Contrast', 'Ink High Contrast Light']) {
    it(`${version} holds 9:1`, () => {
      const [, hc] = MADE.find(([n]) => n === version)!
      const on = [hc['--paper'], ...[['--diff-add', 8], ['--diff-del', 8], ['--diff-add', 14], ['--diff-del', 14]].map(([t, p]) => wash(hc[t as string], hc['--paper'], p as number))]
      const low = ROLES.flatMap((r) => on.filter((g) => contrast(hc[`--syn-${r}`], g) < 9).map((g) => `${r} on ${g} ${contrast(hc[`--syn-${r}`], g).toFixed(2)}`))
      expect(low).toEqual([])
    })
  }
})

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

/** A token's value as a colour, following var() within the theme. */
function resolve(theme: Record<string, string>, name: string): string {
  let v = theme[name] ?? ''
  for (let i = 0; i < 5 && v.startsWith('var('); i++) v = theme[v.slice(4, -1).trim()] ?? ''
  return v
}

/** colour laid over ground at this percentage, as color-mix(in srgb, colour N%, transparent) paints it. */
export function wash(colour: string, ground: string, percent: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16)
  return '#' + [0, 1, 2].map((i) => Math.round(ch(colour, i) * (percent / 100) + ch(ground, i) * (1 - percent / 100)).toString(16).padStart(2, '0')).join('')
}

/** The percentage a wash token mixes at, from its color-mix(). */
const percentOf = (token: string) => Number(/(\d+)%/.exec(values(styles, ':root, .code-ground, .block-ground')[token] ?? '')?.[1])

/** The roles under 4.5:1 on a ground, as "role ratio". */
const lowOn = (theme: Record<string, string>, ground: string) =>
  ROLES.filter((r) => contrast(theme[`--syn-${r}`], ground) < 4.5).map((r) => `${r} ${contrast(theme[`--syn-${r}`], ground).toFixed(2)}`)

describe('every syntax role reads on the diff washes', () => {
  it('finds the washes', () => {
    expect([percentOf('--diff-add-wash'), percentOf('--diff-del-wash'), percentOf('--diff-add-mark'), percentOf('--diff-del-mark')]).toEqual([8, 8, 14, 14])
  })
  for (const [name, theme] of THEMES) {
    for (const [token, colour] of [
      ['--diff-add-wash', '--diff-add'],
      ['--diff-del-wash', '--diff-del'],
      ['--diff-add-mark', '--diff-add'],
      ['--diff-del-mark', '--diff-del'],
    ]) {
      it(`${name}: ${token}`, () => {
        expect(lowOn(theme, wash(resolve(theme, colour), theme['--paper'], percentOf(token)))).toEqual([])
      })
    }
  }

  // Every other wash code sits on, in the diffs and blame (#1137): moved and renamed lines and
  // words, formatting, blame's How old and what a step changed. Read from the sources, so a new
  // wash is checked as it's added. A tone (--tone) is any of the move tones, or what it falls back to.
  const views = import.meta.glob(['./diff/UnifiedDiff.svelte', './diff/SplitDiff.svelte', './diff/BlameView.svelte'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
  const TONES = ['--diff-move-0', '--diff-move-1', '--diff-move-2', '--diff-move-3']
  const viewWashes = Object.entries(views).flatMap(([file, source]) =>
    [...source.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap((m) =>
      [...m[2].matchAll(/background:\s*color-mix\(in srgb, var\((--[\w-]+)(?:, var\((--[\w-]+)\))?\) (\d+)%, transparent\)/g)].flatMap((d) =>
        (d[1] === '--tone' ? [...TONES, d[2]] : [d[1]]).map((colour) => ({ where: `${file.slice(7)} ${m[1].trim().replace(/\s+/g, ' ')}`, colour, percent: Number(d[3]) })),
      ),
    ),
  )
  it('finds the diffs’ and blame’s washes', () => {
    expect(viewWashes.length).toBeGreaterThan(15)
  })
  for (const [name, theme] of THEMES.slice(2)) {
    it(`${name}: the diffs’ and blame’s washes`, () => {
      const low = viewWashes.flatMap((w) => lowOn(theme, wash(resolve(theme, w.colour), theme['--paper'], w.percent)).map((r) => `${w.where} (${w.colour} ${w.percent}%): ${r}`))
      expect(low).toEqual([])
    })
  }

  // The conflict tool's sides wash its code lines and words, on the code ground. Its legend's
  // swatches hold no text.
  const conflict = (import.meta.glob('./diff/ConflictView.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)['./diff/ConflictView.svelte']
  const sideWashes = [...conflict.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => !/\.key\b/.test(m[1]))
    .flatMap((m) => [...m[2].matchAll(/background:\s*color-mix\(in srgb, var\((--diff-[\w-]+)\) (\d+)%, transparent\)/g)].map((d) => ({ where: m[1].trim(), colour: d[1], percent: Number(d[2]) })))
  it('finds the conflict tool’s side washes', () => {
    expect(sideWashes.length).toBeGreaterThan(6)
  })
  for (const [name, theme] of THEMES.slice(2)) {
    it(`${name}: the conflict tool’s sides`, () => {
      const low = sideWashes.flatMap((w) => lowOn(theme, wash(resolve(theme, w.colour), theme['--paper'], w.percent)).map((r) => `${w.where} (${w.colour} ${w.percent}%): ${r}`))
      expect(low).toEqual([])
    })
  }
})
