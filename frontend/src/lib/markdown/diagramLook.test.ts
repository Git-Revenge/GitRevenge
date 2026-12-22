import { describe, expect, it } from 'vitest'
import { hex, isDark, lookFrom, mix, rgbOf, type Rgb, type Tokens } from './diagramLook.svelte'

// Ink's light window and its dark code ground, as style.css has them.
const light: Tokens = {
  paper: [251, 247, 239],
  raised: [244, 238, 226],
  deep: [236, 228, 213],
  edge: [221, 211, 193],
  ink: [43, 36, 32],
  mute: [107, 98, 90],
  link: [201, 0, 96],
  accentA: [26, 91, 110],
  accentB: [107, 58, 110],
  accentC: [138, 90, 60],
  warning: [168, 108, 0],
  lanes: [
    [203, 1, 98],
    [26, 91, 110],
    [107, 58, 110],
    [138, 90, 60],
    [138, 92, 0],
    [61, 138, 159],
  ],
}
const dark: Tokens = { ...light, paper: [42, 34, 32], raised: [50, 40, 37], deep: [58, 46, 42], edge: [69, 54, 47], ink: [244, 236, 221], mute: [168, 158, 143] }

describe('colours', () => {
  it('writes, mixes and reads them', () => {
    expect(hex([203, 1, 98])).toBe('#cb0162')
    expect(hex([300, -4, 127.6])).toBe('#ff0080')
    expect(mix([255, 0, 0], [0, 0, 255], 0.25)).toEqual([63.75, 0, 191.25])
    expect(rgbOf('rgb(203, 1, 98)')).toEqual([203, 1, 98])
    expect(rgbOf('rgba(26 91 110 / 0.5)')).toEqual([26, 91, 110])
    expect(rgbOf('color(srgb 1 0.5 0)')).toEqual([255, 127.5, 0])
  })

  it('tells a dark ground from a light one', () => {
    expect(isDark(light.paper)).toBe(false)
    expect(isDark(dark.paper)).toBe(true)
    expect(isDark([0, 0, 0] as Rgb)).toBe(true)
  })
})

describe('the look of a drawing', () => {
  it('is the tokens it sits on, for Mermaid’s base theme', () => {
    const look = lookFrom(light, 'Fraunces Variable, Georgia, serif')
    const v = look.variables
    expect(look.dark).toBe(false)
    expect(v.darkMode).toBe(false)
    expect(v.fontFamily).toBe('Fraunces Variable, Georgia, serif')
    expect(v.background).toBe('#fbf7ef')
    expect(v.mainBkg).toBe('#f4eee2')
    expect(v.textColor).toBe('#2b2420')
    expect(v.lineColor).toBe('#6b625a')
    // The tree's colours for keys and values.
    expect(v.jsonKeyColor).toBe('#1a5b6e')
    expect(v.jsonStringColor).toBe('#8a5a3c')
    expect(v.jsonNumberColor).toBe('#6b3a6e')
    // Depths and palettes from the lanes, twelve long.
    expect(v.borderColorArray).toHaveLength(12)
    expect((v.borderColorArray as string[]).slice(0, 2)).toEqual(['#cb0162', '#1a5b6e'])
    expect((v.borderColorArray as string[])[6]).toBe('#cb0162')
    // Never the rose that marks a change, at any depth.
    expect(Array.from({ length: 12 }, (_, i) => v[`jsonBorder${i}`])).not.toContain('#cb0162')
    expect(v.jsonBorder0).toBe('#1a5b6e')
    expect(v.pie1).toBe('#cb0162')
    expect(v.git7).toBe('#1a5b6e')
    expect(v.git8).toBeUndefined()
    // Washes for changed and found rows, over the boxes' ground.
    expect(look.paint.changed.stroke).toBe('#c90060')
    expect(look.paint.match.stroke).toBe('#1a5b6e')
    expect(look.paint.added.fill).toBe(hex(mix(light.link, light.raised, 0.16)))
  })

  it('is dark on a dark ground', () => {
    const look = lookFrom(dark, 'serif')
    expect(look.dark).toBe(true)
    expect(look.variables.darkMode).toBe(true)
    expect(look.variables.textColor).toBe('#f4ecdd')
    expect(look.variables.mainBkg).toBe('#322825')
  })
})
