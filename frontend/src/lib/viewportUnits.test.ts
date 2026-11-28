import { describe, expect, it } from 'vitest'

// The app's zoom is CSS zoom on the root, which scales vh and vw too: at 150%, 100vh is half
// as tall again as the window, and a dialog sized to fit it runs off the top and bottom (#1106).
// Styles use --vh and --vw instead, which undo the zoom (style.css).

const sources = {
  ...import.meta.glob('./**/*.svelte', { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob('../style.css', { query: '?raw', import: 'default', eager: true }),
} as Record<string, string>

/** The viewport units a source uses directly, outside comments and the --vh/--vw definitions. */
export function viewportUnits(source: string): string[] {
  const bare = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split('\n')
    .filter((line) => !/--v[hw]\s*:/.test(line))
    .join('\n')
  return [...bare.matchAll(/(?<![\w.-])\d+(?:\.\d+)?(?:[sdl]?v(?:h|w|min|max|b|i))\b/g)].map((m) => m[0])
}

describe('viewportUnits', () => {
  it('finds vh, vw and their kin, but not in comments or the zoom-proof units', () => {
    expect(viewportUnits('max-height: calc(100vh - 32px); width: min(400px, 90vw); height: 50dvh;')).toEqual(['100vh', '90vw', '50dvh'])
    expect(viewportUnits('/* at 150%, 100vh drew taller */ max-height: calc(100 * var(--vh) - 32px);')).toEqual([])
    expect(viewportUnits('  --vh: calc(1vh / var(--zoom, 1));')).toEqual([])
    expect(viewportUnits('const v = "a1vh"; .svh-like {}')).toEqual([])
  })
})

describe('viewport units at any zoom', () => {
  it('finds the sources to check', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(40)
  })

  for (const [file, source] of Object.entries(sources)) {
    it(`${file} sizes to the window with --vh and --vw`, () => {
      expect(viewportUnits(source)).toEqual([])
    })
  }
})
