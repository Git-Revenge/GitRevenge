import { describe, expect, it } from 'vitest'

// A code theme is one block of tokens on .code-ground (#1127). The diff views take added,
// removed, moves, renames, formatting, hunks, the current place and a conflict's sides from the
// --diff-* tokens, so a theme can set them, never from the window's status, lane or syntax
// colours (style.css explains the tokens).

const sources = import.meta.glob(['./diff/*.svelte', './PatchView.svelte', './VersionPairView.svelte'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const styles = (import.meta.glob('../style.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)['../style.css']

/** What a file must not read, by file; every diff view keeps off lanes and the status washes. */
const NOT_FOR_DIFFS: Record<string, string[]> = {
  './diff/UnifiedDiff.svelte': ['--success', '--danger', '--syn-string', '--syn-number', '--syn-keyword', '--code-punctuation'],
  './diff/SplitDiff.svelte': ['--success', '--danger', '--syn-string', '--syn-number', '--syn-keyword', '--code-punctuation'],
  './diff/DiffView.svelte': ['--success', '--danger', '--syn-string', '--syn-number'],
  './PatchView.svelte': ['--success', '--danger', '--syn-keyword'],
  './VersionPairView.svelte': ['--success', '--danger', '--syn-keyword'],
  './diff/ConflictView.svelte': ['--code-string', '--code-function', '--code-number', '--code-type', '--code-keyword'],
}
const EVERYWHERE = ['--lane-0', '--lane-1', '--lane-2', '--lane-3', '--lane-4', '--lane-5', '--success-wash', '--danger-wash']

/** The custom properties a source reads with var(), outside CSS comments. */
export function reads(source: string): Set<string> {
  const bare = source.replace(/\/\*[\s\S]*?\*\//g, '')
  return new Set([...bare.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]))
}

/** The custom properties the rule blocks with exactly this selector set (spacing aside). */
export function sets(css: string, selector: string): Set<string> {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const plain = (s: string) => s.replace(/\s+/g, ' ').trim()
  const out = new Set<string>()
  for (const m of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (plain(m[1]) !== plain(selector)) continue
    for (const d of m[2].matchAll(/(--[\w-]+)\s*:/g)) out.add(d[1])
  }
  return out
}

describe('reads and sets', () => {
  it('finds var() reads, but not in comments', () => {
    expect([...reads('color: var(--diff-add); /* var(--success) */ background: color-mix(in srgb, var( --x) 9%, transparent);')]).toEqual(['--diff-add', '--x'])
  })
  it('finds what one selector sets', () => {
    expect([...sets(':root {\n  --a: 1;\n}\n.code-ground {\n  --b: var(--a);\n  color: red;\n}', '.code-ground')]).toEqual(['--b'])
  })
})

describe('diff colours come from the code tokens', () => {
  it('finds the sources to check', () => {
    expect(Object.keys(sources)).toEqual(expect.arrayContaining(Object.keys(NOT_FOR_DIFFS)))
  })

  for (const [file, source] of Object.entries(sources)) {
    const used = reads(source)
    it(`${file} keeps off the lanes and the status washes`, () => {
      expect(EVERYWHERE.filter((t) => used.has(t))).toEqual([])
    })
    if (NOT_FOR_DIFFS[file]) {
      it(`${file} takes its diff colours from --diff-*`, () => {
        expect(NOT_FOR_DIFFS[file].filter((t) => used.has(t))).toEqual([])
      })
    }
  }

  it('sets every --diff-* token a view reads, on the code ground and outside it', () => {
    const used = new Set([...Object.values(sources)].flatMap((s) => [...reads(s)]).filter((t) => t.startsWith('--diff-')))
    const washes = sets(styles, ':root, .code-ground, .block-ground')
    const onGround = new Set([...sets(styles, '.code-ground'), ...washes])
    const outside = new Set([...sets(styles, ':root'), ...sets(styles, ":root, :root[data-theme='light']"), ...washes])
    expect(used.size).toBeGreaterThan(10)
    expect([...used].filter((t) => !onGround.has(t))).toEqual([])
    expect([...used].filter((t) => !outside.has(t))).toEqual([])
  })
})
