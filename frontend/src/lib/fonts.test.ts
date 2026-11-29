import { describe, expect, it } from 'vitest'
import { BUNDLED_UI_FONTS, bundledFont, isNamed, leading } from './fonts'

const styles = (import.meta.glob('../style.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)['../style.css']

describe('the bundled interface fonts (#1147)', () => {
  it('are the four that come with the app', () => {
    expect(BUNDLED_UI_FONTS.map((f) => f.name)).toEqual(['Fraunces', 'Inter', 'Atkinson Hyperlegible', 'JetBrains Mono'])
  })

  it('lead the interface font by their own families', () => {
    expect(leading('ui', 'Inter')).toBe('"Inter Variable", system-ui, sans-serif')
    expect(leading('ui', 'Atkinson Hyperlegible')).toMatch(/^"Atkinson Hyperlegible Next Variable"/)
  })

  it('are a font named by hand for code, where only JetBrains Mono comes with the app', () => {
    expect(bundledFont('code', 'Inter')).toBeUndefined()
    expect(leading('code', 'Inter')).toBe('"Inter"')
    expect(isNamed('Inter')).toBe(true)
    expect(isNamed('Inter', 'ui')).toBe(false)
    expect(isNamed('Segoe UI', 'ui')).toBe(true)
  })

  // A family the stylesheet never loads would fall back without a word.
  for (const f of BUNDLED_UI_FONTS) {
    const family = /^"([^"]+)"/.exec(f.stack)![1]
    it(`${f.name} is loaded by style.css`, () => {
      expect(styles).toContain(`'${family}'`)
      const pkg = family.replace(/ Variable$/, '').toLowerCase().replaceAll(' ', '-')
      expect(styles).toMatch(new RegExp(`@import '@fontsource-variable/${pkg}/`))
    })
  }
})
