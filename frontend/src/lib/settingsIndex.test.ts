import { describe, expect, it } from 'vitest'
import { SECTIONS, SETTINGS, searchSettings } from './settingsIndex'

const ids = (q: string) => searchSettings(q).map((s) => s.id)

describe('searching the settings', () => {
  it('finds a setting by its name, in any case', () => {
    expect(ids('zoom')).toEqual(['zoom'])
    expect(ids('ZOOM')).toEqual(['zoom'])
    expect(ids('line diff')).toContain('algorithm')
  })

  it('finds a setting by its line of explanation', () => {
    expect(ids('left out')).toEqual(['hidden'])
  })

  it('finds a setting by the words it is known by', () => {
    // The code's ground can be dark too (#1131).
    expect(ids('dark')).toEqual(['theme', 'codeTheme'])
    expect(ids('parchment')).toEqual(['codeTheme'])
    // The window's theme and light or dark are both found as a theme (#1148).
    expect(ids('corporate')).toEqual(['uiTheme'])
    expect(ids('theme')).toEqual(expect.arrayContaining(['uiTheme', 'theme', 'codeTheme']))
    expect(ids('remote')).toEqual(expect.arrayContaining(['pushDefault', 'pushName']))
    expect(ids('myers')).toEqual(['algorithm'])
  })

  it('needs every word, each anywhere in the setting', () => {
    expect(ids('zoom dark')).toEqual([])
    expect(ids('tags push')).toEqual(['tags'])
    expect(ids('  bot   authors ')).toEqual(['bots'])
  })

  it('finds nothing for an empty search, or a word no setting has', () => {
    expect(ids('')).toEqual([])
    expect(ids('   ')).toEqual([])
    expect(ids('quantum')).toEqual([])
  })

  it('gives every setting a section that exists, and a key used once', () => {
    const sections = new Set<string>(SECTIONS.map((s) => s.id))
    for (const s of SETTINGS) expect(sections.has(s.section), s.id).toBe(true)
    expect(new Set(SETTINGS.map((s) => s.id)).size).toBe(SETTINGS.length)
    for (const s of SECTIONS) expect(SETTINGS.some((x) => x.section === s.id), s.id).toBe(true)
  })
})
