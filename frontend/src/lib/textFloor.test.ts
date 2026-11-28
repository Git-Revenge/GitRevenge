import { describe, expect, it } from 'vitest'

// The design system's floor for text is 12px, in stylesheets and on the graph's canvas alike.
const FLOOR = 12

const sources = {
  ...import.meta.glob('./**/*.svelte', { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob('../style.css', { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob('./graph/draw.ts', { query: '?raw', import: 'default', eager: true }),
} as Record<string, string>

/** Every pixel font size in a source: CSS rules, bare or times a text scale (#1115), and the
 * sizes in canvas font strings. */
export function fontSizes(source: string): number[] {
  const css = [...source.matchAll(/font-size:\s*(?:calc\(\s*)?([\d.]+)px/g)].map((m) => Number(m[1]))
  const canvas = [...source.matchAll(/setFont\([^\n]*?\$\{([^}]*)\}px|setFont\(ctx, `(?:\d+ )?([\d.]+)px/g)].flatMap((m) => (m[2] ? [Number(m[2])] : [...m[1].matchAll(/\d+(?:\.\d+)?/g)].map((n) => Number(n[0]))))
  return [...css, ...canvas]
}

/**
 * Pixel font sizes that follow neither the interface size nor the code size (#1114): each one is
 * written calc(Npx * var(--ui-scale)), or calc(Npx * var(--code-scale)) for file contents, as are
 * the button size tokens.
 */
export function fixedSizes(source: string): string[] {
  const bare = source.replace(/\/\*[\s\S]*?\*\//g, '')
  return [...bare.matchAll(/(?:font-size|--btn-fs-[a-z]+):\s*([^;}\n]*\d+(?:\.\d+)?px[^;}\n]*)/g)].map((m) => m[1].trim()).filter((v) => !/\* var\(--(?:ui|code)-scale\)\)(?:\s*!important)?$/.test(v))
}

describe('fixedSizes', () => {
  it('finds a pixel size that ignores the text scales, and passes one that follows them', () => {
    expect(fixedSizes('font-size: 13px; font-size: calc(13px * var(--ui-scale)); font-size: calc(12px * var(--code-scale)) !important;')).toEqual(['13px'])
    expect(fixedSizes('--btn-fs-sm: 13px; --btn-fs-md: calc(14px * var(--ui-scale));')).toEqual(['13px'])
    expect(fixedSizes('/* font-size: 13px */ font-size: 1.1em; font-size: var(--fs);')).toEqual([])
    expect(fixedSizes('font-size: clamp(40px, 5vw, 68px); font-size: calc(clamp(40px, 5vw, 68px) * var(--ui-scale));')).toEqual(['clamp(40px, 5vw, 68px)'])
  })
})

describe('fontSizes', () => {
  it('reads CSS and canvas sizes, including ones chosen by a condition', () => {
    expect(fontSizes('font-size: 11px; font-size: 14.5px;')).toEqual([11, 14.5])
    expect(fontSizes('font-size: calc(11px * var(--ui-scale)); font-size: calc(13px * var(--code-scale));')).toEqual([11, 13])
    expect(fontSizes('setFont(ctx, `500 9.5px ${MONO}`)')).toEqual([9.5])
    expect(fontSizes('setFont(ctx, `${comfortable ? 14.5 : 13.5}px ${SERIF}`)')).toEqual([14.5, 13.5])
  })
})

describe('text sizes', () => {
  it('finds the sources to check', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(40)
  })

  for (const [file, source] of Object.entries(sources)) {
    it(`${file} stays at or above ${FLOOR}px`, () => {
      expect(fontSizes(source).filter((s) => s < FLOOR)).toEqual([])
    })

    if (!file.endsWith('.ts'))
      it(`${file} sizes its text by the interface or code size`, () => {
        expect(fixedSizes(source)).toEqual([])
      })
  }
})
