// Builds the code colour families besides Ink (#1132) from scripts/code-themes.json, the colours
// as their authors publish them:
//   src/codeThemes.css      a block of code ground tokens for each version
//   src/lib/codeFamilies.ts the families for Settings › Look: names, swatches, credits
// Each colour keeps its hue and chroma; only its OKLCH lightness moves, a step at a time, until it
// holds the family's target (4.5:1, or 9:1 for Ink High Contrast) on the ground, the inset ground,
// the diff's line washes and changed-word marks, and the conflict tool's side washes.
//
//   node scripts/code-themes.mjs           write both files
//   node scripts/code-themes.mjs --check   fail if they aren't what the sources make
//   node scripts/code-themes.mjs --report  say which colours moved, from what to what
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'

/** The washes text sits on, as a tint and the percentage it's mixed at: the line washes and
 * changed-word marks (style.css), the conflict tool's sides (ConflictView.svelte), and the moved
 * and renamed words and blame's How old (UnifiedDiff, SplitDiff, BlameView; #1137). */
export const WASHES = [
  ['add', 8],
  ['del', 8],
  ['add', 14],
  ['del', 14],
  ['ours', 10],
  ['theirs', 10],
  ['edited', 10],
  ['ours', 14],
  ['theirs', 14],
  ['move0', 14],
  ['move1', 14],
  ['move2', 14],
  ['move3', 14],
  ['rename', 14],
  ['accent', 14],
  ['accentC', 8],
]

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
const toHex = (rgb) => '#' + rgb.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, '0')).join('')
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const gam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.max(0, c) ** (1 / 2.4) - 0.055)
const lum = (h) => {
  const [r, g, b] = hex(h).map(lin)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** WCAG contrast between two #rrggbb colours. */
export const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
/** fg laid over bg at share p (0 to 1), as color-mix(in srgb, fg N%, transparent) paints it. */
export const mix = (fg, bg, p) => toHex(hex(fg).map((c, i) => c * p + hex(bg)[i] * (1 - p)))
const rgbList = (h) => hex(h).map((c) => Math.round(c * 255)).join(', ')
const rgba = (h, a) => `rgba(${rgbList(h)}, ${a})`

function toOklch(h) {
  const [r, g, b] = hex(h).map(lin)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return [L, Math.hypot(A, B), Math.atan2(B, A)]
}
function fromOklch([L, C, H]) {
  const A = C * Math.cos(H)
  const B = C * Math.sin(H)
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
  return toHex([4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(gam))
}

/** The colours a version reads as text, by where they come from in the sources. */
const TEXT = ['fg', 'comment', 'keyword', 'string', 'number', 'constant', 'func', 'type', 'prop', 'op', 'punct', 'tag', 'escape', 'attribute', 'add', 'del', 'soft']

/** Fills the roles a source leaves out from the ones it has. */
function complete(v) {
  return { ...v, constant: v.constant ?? v.number, attribute: v.attribute ?? v.prop, op: v.op ?? v.keyword, punct: v.punct ?? v.fg, tag: v.tag ?? v.keyword, escape: v.escape ?? v.string, warning: v.warning ?? v.number, soft: mix(v.fg, v.bg, 0.82) }
}

/** The grounds a version's text sits on, for its colours now. */
function grounds(c, dark) {
  const inset = insetOf(c.bg, c.fg, dark)
  const tint = { add: c.add, del: c.del, ours: c.string, theirs: c.func, edited: c.number, move0: c.string, move1: c.func, move2: c.type, move3: c.number, rename: c.warning, accent: c.keyword, accentC: c.type }
  return [c.bg, inset, ...WASHES.map(([t, p]) => mix(tint[t], c.bg, p / 100))]
}
/** The inset ground, for the conflict tool's editor and config history: deeper on a dark ground,
 * warmer on a light one, as Ink's are. */
const insetOf = (bg, fg, dark) => (dark ? mix('#000000', bg, 0.35) : mix(fg, bg, 0.04))

/** A version's colours, each moved in lightness until it holds the target on every ground. Says
 * which moved. Tints are text too, so this goes round until nothing moves. */
export function adjust(source, target) {
  const c = complete(source)
  const dark = lum(c.bg) < 0.2
  const moved = {}
  for (let pass = 0; pass < 6; pass++) {
    let any = false
    for (const role of TEXT) {
      const on = grounds(c, dark)
      const worst = (x) => Math.min(...on.map((g) => ratio(x, g)))
      if (worst(c[role]) >= target) continue
      let [L, C, H] = toOklch(c[role])
      let x = c[role]
      for (let i = 0; i < 200 && worst(x) < target; i++) {
        L = Math.min(1, Math.max(0, L + (dark ? 0.004 : -0.004)))
        x = fromOklch([L, C, H])
      }
      if (x !== c[role]) {
        moved[role] = [moved[role]?.[0] ?? c[role], x]
        c[role] = x
        any = true
      }
    }
    if (!any) break
  }
  return { colours: c, dark, moved }
}

/** The custom properties a version sets on the code ground, as style.css's Ink blocks do. */
function tokens(c, dark) {
  const inset = insetOf(c.bg, c.fg, dark)
  return {
    '--paper': c.bg,
    '--paper-warm': mix(c.fg, c.bg, 0.05),
    '--paper-deep': mix(c.fg, c.bg, 0.09),
    '--paper-edge': mix(c.fg, c.bg, 0.2),
    '--ink': c.fg,
    '--ink-soft': c.soft,
    '--ink-mute': c.comment,
    '--ink-faint': c.comment,
    '--accent': c.keyword,
    '--on-accent': c.bg,
    '--link': c.keyword,
    '--link-hover': c.fg,
    '--accent-a': c.string,
    '--accent-b': c.func,
    '--accent-c': c.type,
    '--hairline': rgba(c.fg, dark ? 0.12 : 0.1),
    '--wash-hover': rgba(c.fg, 0.05),
    '--selected': rgba(c.keyword, dark ? 0.16 : 0.12),
    '--selection': rgba(c.keyword, dark ? 0.28 : 0.22),
    '--highlight': rgba(c.warning, dark ? 0.32 : 0.28),
    '--success': c.add,
    '--warning': c.warning,
    '--danger': c.del,
    '--scrim': dark ? 'rgba(0, 0, 0, 0.5)' : rgba(c.fg, 0.35),
    '--shadow': dark ? '0 10px 36px rgba(0, 0, 0, 0.5)' : `0 10px 36px ${rgba(c.fg, 0.18)}`,
    '--lift-rgb': dark ? '255, 255, 255' : rgbList(c.fg),
    '--lane-0': c.keyword,
    '--lane-1': c.string,
    '--lane-2': c.func,
    '--lane-3': c.type,
    '--lane-4': c.number,
    '--lane-5': c.tag,
    '--code-bg': inset,
    '--code-text': c.fg,
    '--code-comment': c.comment,
    '--code-keyword': c.keyword,
    '--code-function': c.func,
    '--code-string': c.string,
    '--code-number': c.number,
    '--code-type': c.type,
    '--code-punctuation': c.punct,
    '--syn-keyword': c.keyword,
    '--syn-string': c.string,
    '--syn-escape': c.escape,
    '--syn-number': c.number,
    '--syn-constant': c.constant,
    '--syn-comment': c.comment,
    '--syn-function': c.func,
    '--syn-type': c.type,
    '--syn-property': c.prop,
    '--syn-variable': c.fg,
    '--syn-operator': c.op,
    '--syn-punctuation': c.punct,
    '--syn-tag': c.tag,
    '--syn-attribute': c.attribute,
    '--syn-heading': c.keyword,
    '--syn-invalid': c.del,
    '--diff-add': c.add,
    '--diff-del': c.del,
    '--diff-move-0': c.string,
    '--diff-move-1': c.func,
    '--diff-move-2': c.type,
    '--diff-move-3': c.number,
    '--diff-rename': c.warning,
    '--diff-format': c.punct,
    '--diff-hunk': c.keyword,
    '--diff-current': c.keyword,
    '--diff-ours': c.string,
    '--diff-theirs': c.func,
    '--diff-edited': c.number,
    '--diff-suggested': c.type,
  }
}

/** Where a version's block applies. Each beats Ink's own blocks in style.css by specificity, so
 * the order the files load in doesn't matter. A dark version: in a dark window unless the code is
 * always light, and wherever it's always dark (a dark-only family always is). A light version: in
 * a light window unless the code is always dark, and in a dark window when it's always light. */
export function selectors(id, version) {
  const r = `:root[data-code-theme='${id}']`
  return version === 'dark'
    ? [`${r}[data-theme='dark']:not([data-code-ground='light']) .code-ground`, `${r}[data-code-ground='dark'] .code-ground`]
    : [`${r}[data-theme='light']:not([data-code-ground='dark']) .code-ground`, `${r}[data-theme='dark'][data-code-ground='light'] .code-ground`]
}

const HEAD = 'Made by scripts/code-themes.mjs from scripts/code-themes.json (#1132). Don’t edit it: change the sources and run the script.'

/** The two files the sources make, and what moved. */
export function build(sources) {
  const families = []
  const blocks = []
  const report = []
  for (const f of sources.families) {
    const target = f.target ?? 4.5
    const fam = { id: f.id, name: f.name, versions: {}, swatch: {}, adjusted: false, ...(f.credit ? { credit: { work: f.credit.work, href: f.credit.href, licence: f.credit.licence } } : {}) }
    for (const version of ['light', 'dark']) {
      const v = f.versions[version]
      if (!v) continue
      const { colours, dark, moved } = adjust(v, target)
      fam.versions[version] = v.name
      fam.swatch[version] = { ground: colours.bg, keyword: colours.keyword, string: colours.string, func: colours.func, number: colours.number }
      // The text and its paler shade are made here, not chosen; a family moved when a colour its
      // author chose did.
      const chosen = Object.keys(moved).filter((r) => r !== 'soft')
      if (chosen.length) fam.adjusted = true
      report.push(`${v.name}: ${chosen.length ? chosen.map((r) => `${r} ${moved[r][0]} → ${moved[r][1]}`).join(', ') : 'as published'}`)
      const t = tokens(colours, dark)
      blocks.push(`/* ${v.name}${chosen.length ? ', adjusted for contrast' : ''}. */\n${selectors(f.id, version).join(',\n')} {\n${Object.entries(t)
        .map(([k, x]) => `  ${k}: ${x};`)
        .join('\n')}\n\n  color-scheme: ${dark ? 'dark' : 'light'};\n}\n`)
    }
    families.push(fam)
  }
  const css = `/* ${HEAD} */\n\n${blocks.join('\n')}`
  const ts = `// ${HEAD}\nimport type { CodeFamily } from './codeTheme'\n\nexport const MADE_FAMILIES: CodeFamily[] = ${JSON.stringify(families, null, 2)}\n`
  return { css, ts, report }
}

const here = dirname(fileURLToPath(import.meta.url))
const OUT = { css: join(here, '../src/codeThemes.css'), ts: join(here, '../src/lib/codeFamilies.ts') }

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const made = build(JSON.parse(readFileSync(join(here, 'code-themes.json'), 'utf8')))
  if (process.argv.includes('--report')) console.log(made.report.join('\n'))
  else if (process.argv.includes('--check')) {
    const stale = Object.entries(OUT).filter(([k, p]) => readFileSync(p, 'utf8') !== made[k])
    if (stale.length) {
      console.error(`Out of date: ${stale.map(([, p]) => p).join(', ')}. Run node scripts/code-themes.mjs.`)
      process.exit(1)
    }
  } else for (const [k, p] of Object.entries(OUT)) writeFileSync(p, made[k])
}
