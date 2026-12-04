import { expect, test, type Page } from '@playwright/test'
import { calls, open } from './support'

// #1148: the window's theme, apart from light or dark. Ink is the default; Corporate is slate and
// steel blue in Inter, with GitHub's code colours to match. The window follows at once, and the
// code colours follow the theme unless a family is chosen by name.

const prefs = (over: Record<string, unknown> = {}) => ({ theme: '', uiTheme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: '/usr/bin/git', cloneDir: '', zoom: 100, textSize: 100, codeSize: 13, uiFont: '', codeFont: '', codeTheme: '', codeGround: '', ...over })
const saves = async (page: Page) => (await calls(page, 'SetPreference')).map((c) => [c[1], (c[0] as Record<string, unknown>)[c[1] as string]])
const root = (page: Page) => page.evaluate(() => ({ uiTheme: document.documentElement.dataset.uiTheme ?? '', codeTheme: document.documentElement.dataset.codeTheme ?? '' }))
const body = (page: Page) => page.evaluate(() => ({ background: getComputedStyle(document.body).backgroundColor, font: getComputedStyle(document.body).fontFamily }))
const themes = (page: Page) => page.getByRole('group', { name: 'Theme', exact: true })
const codeMeta = (page: Page) => page.getByTestId('sample-code').locator('.sample-meta')

test('the Theme row offers all four, with Ink chosen', async ({ page }) => {
  await open(page, 'settings', { responses: { Preferences: prefs() } })
  // Ink's titles keep their case (#1159).
  expect(await page.getByRole('heading', { name: 'Look', exact: true }).evaluate((el) => getComputedStyle(el).textTransform)).toBe('none')
  await expect(themes(page).locator('.family-name')).toHaveText(['Ink', 'Corporate', 'Phosphor', 'High Contrast'])
  await expect(themes(page).getByRole('button', { name: /^Ink/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('group', { name: 'Light or dark', exact: true })).toBeVisible()
  expect(await root(page)).toEqual({ uiTheme: '', codeTheme: '' })
})

test('Corporate takes effect at once, with its font and code colours, and Undo puts Ink back', async ({ page }) => {
  await open(page, 'settings', { responses: { Preferences: prefs() } })
  await themes(page).getByRole('button', { name: /^Corporate/ }).click()
  await expect.poll(() => saves(page)).toEqual([['uiTheme', 'corporate']])
  await expect(page.getByRole('status').filter({ hasText: 'Theme: saved.' })).toBeVisible()
  await expect.poll(() => root(page)).toEqual({ uiTheme: 'corporate', codeTheme: 'github' })
  await expect.poll(() => body(page)).toEqual({ background: 'rgb(246, 247, 249)', font: expect.stringMatching(/^"?Inter Variable/) })
  await expect(codeMeta(page)).toHaveText('Code · GitHub Light, JetBrains Mono, 13 px')
  await expect(page.getByRole('combobox', { name: 'Interface font' }).locator('option').first()).toHaveText('The theme’s (Inter)')
  await expect(page.getByRole('group', { name: 'Code colours', exact: true }).getByRole('button', { name: /^Match the theme/ })).toContainText('GitHub')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => root(page)).toEqual({ uiTheme: '', codeTheme: '' })
  await expect.poll(() => body(page)).toEqual({ background: 'rgb(250, 246, 239)', font: expect.stringMatching(/^"?Fraunces Variable/) })
  await expect(codeMeta(page)).toHaveText('Code · Ink Paper, JetBrains Mono, 13 px')
})

test('Corporate follows light or dark as it changes', async ({ page }) => {
  await open(page, 'settings', { responses: { Preferences: prefs({ uiTheme: 'corporate' }) } })
  await expect.poll(() => body(page)).toMatchObject({ background: 'rgb(246, 247, 249)' })
  await page.getByRole('group', { name: 'Light or dark', exact: true }).getByRole('button', { name: 'Dark' }).click()
  await expect.poll(() => body(page)).toMatchObject({ background: 'rgb(22, 27, 34)' })
  await expect(codeMeta(page)).toHaveText('Code · GitHub Dark, JetBrains Mono, 13 px')
  expect(await root(page)).toEqual({ uiTheme: 'corporate', codeTheme: 'github' })
})

test('a family chosen by name stays when the theme changes, Ink included', async ({ page }) => {
  await open(page, 'settings', { responses: { Preferences: prefs({ codeTheme: 'gruvbox' }) } })
  await themes(page).getByRole('button', { name: /^Corporate/ }).click()
  await expect.poll(() => root(page)).toEqual({ uiTheme: 'corporate', codeTheme: 'gruvbox' })
  await page.getByRole('group', { name: 'Code colours', exact: true }).getByRole('button', { name: 'Ink', exact: true }).click()
  await expect.poll(() => saves(page)).toEqual([
    ['uiTheme', 'corporate'],
    ['codeTheme', 'ink'],
  ])
  await expect.poll(() => root(page)).toEqual({ uiTheme: 'corporate', codeTheme: '' })
  await expect(codeMeta(page)).toHaveText('Code · Ink Paper, JetBrains Mono, 13 px')
})

test('Use defaults puts the theme back to Ink', async ({ page }) => {
  await open(page, 'settings', { responses: { Preferences: prefs({ uiTheme: 'corporate' }) } })
  await page.getByRole('button', { name: 'Use defaults' }).click()
  await expect.poll(() => saves(page)).toEqual([['uiTheme', '']])
  await expect(page.getByRole('status').filter({ hasText: 'Theme, fonts, sizes and code colours: defaults in use.' })).toBeVisible()
  await expect.poll(() => root(page)).toEqual({ uiTheme: '', codeTheme: '' })
})

// #1149: Phosphor is all JetBrains Mono, with its own code colours, notes as comments, buttons
// in upper case and dotted links.
test('Phosphor sets everything in mono, with its code colours and its notes as comments', async ({ page }) => {
  await open(page, 'settings', { responses: { Preferences: prefs() } })
  await themes(page).getByRole('button', { name: /^Phosphor/ }).click()
  await expect.poll(() => saves(page)).toEqual([['uiTheme', 'phosphor']])
  await expect.poll(() => root(page)).toEqual({ uiTheme: 'phosphor', codeTheme: 'phosphor' })
  await expect.poll(() => body(page)).toEqual({ background: 'rgb(243, 246, 239)', font: expect.stringMatching(/^"?JetBrains Mono Variable/) })
  await expect(codeMeta(page)).toHaveText('Code · Phosphor Light, JetBrains Mono, 13 px')
  await expect(page.getByRole('combobox', { name: 'Interface font' }).locator('option').first()).toHaveText('The theme’s (JetBrains Mono)')
  // The note before Settings' title reads as a comment, and buttons are upper case.
  const note = page.locator('header .hand').first()
  expect(await note.evaluate((el) => getComputedStyle(el, '::before').content)).toBe('"// "')
  expect(await page.getByRole('button', { name: 'Use defaults' }).evaluate((el) => getComputedStyle(el).textTransform)).toBe('uppercase')
  // Its titles are banners: the panel's and the section's, upper case and tracked (#1159).
  for (const title of [page.getByRole('heading', { name: 'Settings', exact: true }), page.getByRole('heading', { name: 'Look', exact: true })])
    expect(await title.evaluate((el) => [getComputedStyle(el).textTransform, getComputedStyle(el).letterSpacing])).toEqual(['uppercase', expect.stringMatching(/px$/)])
  await page.getByRole('group', { name: 'Light or dark', exact: true }).getByRole('button', { name: 'Dark' }).click()
  await expect.poll(() => body(page)).toMatchObject({ background: 'rgb(12, 16, 13)' })
  await expect(codeMeta(page)).toHaveText('Code · Phosphor Dark, JetBrains Mono, 13 px')
})

// #1150: High Contrast is black and white in Atkinson Hyperlegible, with Ink High Contrast's code
// colours in a light version as well as the dark, chips outlined when on, and links underlined.
test('High Contrast sets Atkinson, outlines what is on, and matches Ink High Contrast in either window', async ({ page }) => {
  await open(page, 'settings', { responses: { Preferences: prefs() } })
  await themes(page).getByRole('button', { name: /^High Contrast/ }).click()
  await expect.poll(() => saves(page)).toEqual([['uiTheme', 'contrast']])
  await expect.poll(() => root(page)).toEqual({ uiTheme: 'contrast', codeTheme: 'ink-contrast' })
  await expect.poll(() => body(page)).toEqual({ background: 'rgb(255, 255, 255)', font: expect.stringMatching(/^"?Atkinson Hyperlegible Next Variable/) })
  await expect(codeMeta(page)).toHaveText('Code · Ink High Contrast Light, JetBrains Mono, 13 px')
  await expect(page.getByRole('combobox', { name: 'Interface font' }).locator('option').first()).toHaveText('The theme’s (Atkinson Hyperlegible)')
  const chip = themes(page).getByRole('button', { name: /^High Contrast/ })
  expect(await chip.evaluate((el) => [getComputedStyle(el).outlineStyle, getComputedStyle(el).outlineWidth])).toEqual(['solid', '2px'])
  await page.getByRole('group', { name: 'Light or dark', exact: true }).getByRole('button', { name: 'Dark' }).click()
  await expect.poll(() => body(page)).toMatchObject({ background: 'rgb(0, 0, 0)' })
  await expect(codeMeta(page)).toHaveText('Code · Ink High Contrast, JetBrains Mono, 13 px')
})

// A note that carries information is never hidden: Corporate sets it as a plain label, upright,
// in Inter (agreed on #1152).
test('in Corporate, a handwritten note is a plain label', async ({ page }) => {
  await open(page, 'settings', { responses: { Preferences: prefs({ uiTheme: 'corporate' }) } })
  await page.getByRole('searchbox', { name: 'Search settings' }).fill('zzzz nothing')
  const note = page.locator('.none .hand')
  await expect(note).toBeVisible()
  const style = await note.evaluate((el) => ({ font: getComputedStyle(el).fontFamily, transform: getComputedStyle(el).transform, size: parseFloat(getComputedStyle(el).fontSize) }))
  expect(style.font).toMatch(/^"?Inter Variable/)
  expect(['none', 'matrix(1, 0, 0, 1, 0, 0)']).toContain(style.transform)
  expect(style.size).toBeGreaterThanOrEqual(12)
})

// #1163: one switch for less motion, data-less-motion on the root: on for the system's reduced
// motion and for High Contrast, and every component's reduced-motion rules key on it.
test.describe('less motion', () => {
  const lightOrDark = (page: Page) => page.getByRole('group', { name: 'Light or dark', exact: true }).getByRole('button', { name: 'Light' })
  const moving = (page: Page) => lightOrDark(page).evaluate((el) => getComputedStyle(el).transitionProperty)
  const less = (page: Page) => page.evaluate(() => 'lessMotion' in document.documentElement.dataset)

  test('High Contrast stills every component, whatever the system says', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    expect(await less(page)).toBe(false)
    expect(await moving(page)).not.toBe('none')
    await themes(page).getByRole('button', { name: /^High Contrast/ }).click()
    await expect.poll(() => less(page)).toBe(true)
    expect(await moving(page)).toBe('none')
    await themes(page).getByRole('button', { name: /^Ink/ }).click()
    await expect.poll(() => less(page)).toBe(false)
  })

  test('the system’s reduced motion stills them in any theme', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page, 'settings', { responses: { Preferences: prefs({ uiTheme: 'corporate' }) } })
    await expect.poll(() => less(page)).toBe(true)
    expect(await moving(page)).toBe('none')
  })

  // #1260: the motion tokens themselves go to zero, so what has no less-motion rule of its own
  // stops too. The tab bar's underline is one: it jumps to the tab picked instead of sliding.
  const tokens = (page: Page) => page.evaluate(() => ['--dur-quick', '--dur-base', '--dur-move', '--dur-enter'].map((t) => getComputedStyle(document.documentElement).getPropertyValue(t).trim()))
  const twoTabs = {
    responses: {
      Environment: { gitVersion: '2.50.0', gitPath: 'git', lfsVersion: '', minVersion: '2.30.0', problem: '' },
      Version: '1.2.3',
      RestoreSession: {
        tabs: [
          { path: '/r', name: 'tidewater', head: 'main' },
          { path: '/s', name: 'saltmarsh', head: 'main' },
        ],
        active: '/r',
        failed: [],
        configTabId: 'gitrevenge:gitconfig',
        configTab: '',
        insightsTabId: 'gitrevenge:insights',
        insightsTab: '',
        ignoreTabId: 'gitrevenge:ignore',
        ignoreTab: '',
        peopleTabId: 'gitrevenge:people',
        peopleTab: '',
      },
      Refs: [],
      CommitSignatures: [],
    },
  }
  const underline = (page: Page) => page.locator('.ink-bar.ready')
  const slides = (page: Page) => underline(page).evaluate((el) => getComputedStyle(el).transitionDuration)

  test('the system’s reduced motion takes every motion token to zero, and the tab bar’s underline jumps', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page, 'app', twoTabs)
    await expect.poll(() => less(page)).toBe(true)
    expect(await tokens(page)).toEqual(['0ms', '0ms', '0ms', '0ms'])
    await expect(underline(page)).toHaveCount(1)
    expect(await slides(page)).toBe('0s, 0s')
    const from = await underline(page).evaluate((el) => el.style.transform)
    await page.getByRole('navigation', { name: 'Open repositories' }).getByText('saltmarsh').click()
    await expect.poll(() => underline(page).evaluate((el) => el.style.transform)).not.toBe(from)
    expect(await underline(page).evaluate((el) => el.getAnimations().length)).toBe(0)
  })

  test('without less motion the tokens keep their lengths, and the underline slides', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await open(page, 'app', twoTabs)
    expect(await less(page)).toBe(false)
    expect(await tokens(page)).toEqual(['120ms', '200ms', '280ms', '420ms'])
    await expect(underline(page)).toHaveCount(1)
    expect(await slides(page)).toBe('0.28s, 0.28s')
  })
})
