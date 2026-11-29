import { expect, test, type Locator, type Page } from '@playwright/test'
import { calls, open } from './support'

// #1131: code colours apart from the window's theme. Ink follows the app by default: Ink Paper in
// a light window, Ink Parchment in a dark one, changing as the window does. Always dark and Always
// light hold one version whatever the window. Toasts and an error's details keep Ink's dark block.

const prefs = (over: Record<string, unknown> = {}) => ({ theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: '/usr/bin/git', cloneDir: '', zoom: 100, textSize: 100, codeSize: 13, uiFont: '', codeFont: '', codeTheme: '', codeGround: '', ...over })
const saves = async (page: Page) => (await calls(page, 'SetPreference')).map((c) => [c[1], (c[0] as Record<string, unknown>)[c[1] as string]])
const background = (l: Locator) => l.evaluate((el) => getComputedStyle(el).backgroundColor)
const colour = (l: Locator) => l.evaluate((el) => getComputedStyle(el).color)
const ground = (page: Page) => page.evaluate(() => document.documentElement.dataset.codeGround ?? '')

const PAPER = 'rgb(250, 246, 239)'
const PARCHMENT = 'rgb(42, 34, 32)'
/** Ink Parchment's ground a step deeper, in a dark window. */
const PARCHMENT_DEEP = 'rgb(26, 18, 16)'
const KEYWORD = { paper: 'rgb(189, 0, 87)', parchment: 'rgb(248, 115, 168)' }

function look(page: Page) {
  const code = page.getByTestId('sample-code')
  return {
    families: page.getByRole('group', { name: 'Code colours', exact: true }),
    grounds: page.getByRole('group', { name: 'Ground', exact: true }),
    code,
    meta: code.locator('.sample-meta'),
    keyword: code.locator('.tok-keyword').first(),
    themes: page.getByRole('group', { name: 'Light or dark', exact: true }),
  }
}

test('Ink follows the app by default: Ink Paper in a light window', async ({ page }) => {
  await open(page, 'settings', { responses: { Preferences: prefs() } })
  const l = look(page)
  // The code colours match the theme, Ink (#1148).
  await expect(l.families.getByRole('button', { name: /^Match the theme/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(l.families.getByRole('button', { name: /^Match the theme/ })).toContainText('Ink')
  await expect(l.grounds.getByRole('button', { name: 'Follow the app' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('The light version in a light window and the dark one in a dark window.')).toBeVisible()
  await expect(l.meta).toHaveText('Code · Ink Paper, JetBrains Mono, 13 px')
  expect(await ground(page)).toBe('')
  expect(await background(l.code)).toBe(PAPER)
  expect(await colour(l.keyword)).toBe(KEYWORD.paper)
  await expect(page.getByRole('button', { name: 'Use defaults' })).toBeDisabled()
})

test('the code follows the window’s theme as it changes', async ({ page }) => {
  await open(page, 'settings', { responses: { Preferences: prefs() } })
  const l = look(page)
  await l.themes.getByRole('button', { name: 'Dark' }).click()
  await expect.poll(() => background(l.code)).toBe(PARCHMENT_DEEP)
  await expect(l.meta).toHaveText('Code · Ink Parchment, JetBrains Mono, 13 px')
  expect(await colour(l.keyword)).toBe(KEYWORD.parchment)
  await l.themes.getByRole('button', { name: 'Light' }).click()
  await expect.poll(() => background(l.code)).toBe(PAPER)
  await expect(l.meta).toHaveText('Code · Ink Paper, JetBrains Mono, 13 px')
  expect(await saves(page)).toEqual([
    ['theme', 'dark'],
    ['theme', 'light'],
  ])
})

test('Always dark keeps Ink Parchment in a light window, and Undo follows the app again', async ({ page }) => {
  await open(page, 'settings', { responses: { Preferences: prefs() } })
  const l = look(page)
  await l.grounds.getByRole('button', { name: 'Always dark' }).click()
  await expect.poll(() => saves(page)).toEqual([['codeGround', 'dark']])
  await expect(page.getByRole('status').filter({ hasText: 'Ground: saved.' })).toBeVisible()
  await expect(l.grounds.getByRole('button', { name: 'Always dark' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Always dark keeps code on Ink Parchment, even in a light window.')).toBeVisible()
  await expect(l.meta).toHaveText('Code · Ink Parchment, JetBrains Mono, 13 px')
  expect(await ground(page)).toBe('dark')
  expect(await background(l.code)).toBe(PARCHMENT)
  expect(await colour(l.keyword)).toBe(KEYWORD.parchment)
  await expect(page.getByRole('button', { name: 'Use defaults' })).toBeEnabled()

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Ground: put back.' })).toBeVisible()
  await expect.poll(() => saves(page)).toEqual([
    ['codeGround', 'dark'],
    ['codeGround', ''],
  ])
  await expect(l.grounds.getByRole('button', { name: 'Follow the app' })).toHaveAttribute('aria-pressed', 'true')
  expect(await ground(page)).toBe('')
  expect(await background(l.code)).toBe(PAPER)
})

test('Always light keeps Ink Paper in a dark window', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await open(page, 'settings', { theme: 'dark', responses: { Preferences: prefs({ theme: 'dark', codeGround: 'light' }) } })
  const l = look(page)
  await expect(l.grounds.getByRole('button', { name: 'Always light' })).toHaveAttribute('aria-pressed', 'true')
  await expect(l.meta).toHaveText('Code · Ink Paper, JetBrains Mono, 13 px')
  expect(await background(l.code)).toBe(PAPER)
  // Follow the app: the dark window's Ink Parchment, a step deeper.
  await l.grounds.getByRole('button', { name: 'Follow the app' }).click()
  await expect.poll(() => background(l.code)).toBe(PARCHMENT_DEEP)
  await expect(l.meta).toHaveText('Code · Ink Parchment, JetBrains Mono, 13 px')
})

test('choosing the family saves it, and the arrow keys move along the grounds', async ({ page }) => {
  await open(page, 'settings', { responses: { Preferences: prefs() } })
  const l = look(page)
  // Match the theme is chosen already: choosing it again saves nothing.
  await l.families.getByRole('button', { name: /^Match the theme/ }).click()
  await l.grounds.getByRole('button', { name: 'Follow the app' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(l.grounds.getByRole('button', { name: 'Always dark' })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(l.grounds.getByRole('button', { name: 'Always light' })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => saves(page)).toEqual([
    ['codeGround', 'dark'],
    ['codeGround', 'light'],
  ])
})

test('Use defaults puts the code colours back with the fonts and sizes', async ({ page }) => {
  await open(page, 'settings', { responses: { Preferences: prefs({ codeGround: 'dark', codeSize: 16 }) } })
  const l = look(page)
  await page.getByRole('button', { name: 'Use defaults' }).click()
  await expect.poll(() => saves(page)).toEqual([
    ['codeSize', 13],
    ['codeGround', ''],
  ])
  await expect(page.getByRole('status').filter({ hasText: 'Theme, fonts, sizes and code colours: defaults in use.' })).toBeVisible()
  await expect(l.grounds.getByRole('button', { name: 'Follow the app' })).toHaveAttribute('aria-pressed', 'true')
  expect(await background(l.code)).toBe(PAPER)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(l.grounds.getByRole('button', { name: 'Always dark' })).toHaveAttribute('aria-pressed', 'true')
  expect(await ground(page)).toBe('dark')
})

test('a search for the colours finds the rows', async ({ page }) => {
  await open(page, 'settings', { responses: { Preferences: prefs() } })
  await page.getByRole('searchbox', { name: 'Search settings' }).fill('parchment')
  await expect(look(page).families).toBeVisible()
  await expect(look(page).grounds).toBeVisible()
  await expect(page.getByRole('group', { name: 'Interface text' })).toHaveCount(0)
})

test('the code ground changes, and Ink’s dark block for toasts and error details stays', async ({ page }) => {
  await open(page, 'settings', { responses: { Preferences: prefs() } })
  const both = () =>
    page.evaluate(() => {
      const make = (cls: string) => {
        const el = document.createElement('div')
        el.className = cls
        document.body.append(el)
        const style = getComputedStyle(el)
        const out = { paper: style.getPropertyValue('--paper').trim(), keyword: style.getPropertyValue('--syn-keyword').trim() }
        el.remove()
        return out
      }
      return { code: make('code-ground'), ink: make('block-ground') }
    })
  expect(await both()).toEqual({ code: { paper: '#faf6ef', keyword: '#bd0057' }, ink: { paper: '#2a2220', keyword: '#f873a8' } })
  await look(page).grounds.getByRole('button', { name: 'Always dark' }).click()
  await expect.poll(both).toEqual({ code: { paper: '#2a2220', keyword: '#f873a8' }, ink: { paper: '#2a2220', keyword: '#f873a8' } })
})

// #1132: the other nine families, each a chip, a dark-only one held dark and one with both versions
// following the window.
test.describe('the other families', () => {
  test('are chips, and those whose colours moved say so', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    const chips = look(page).families.getByRole('button')
    await expect(chips).toHaveCount(12)
    await expect(look(page).families.locator('.family-name')).toHaveText(['Match the theme', 'Ink', 'Ink High Contrast', 'Phosphor', 'GitHub', 'Gruvbox', 'Solarized', 'One', 'Catppuccin', 'Tokyo Night', 'Dracula', 'Nord'])
    await expect(chips.filter({ hasText: 'Solarized' })).toContainText('adjusted for contrast')
    await expect(chips.filter({ hasText: 'Ink High Contrast' })).not.toContainText('adjusted for contrast')
    // Five to a row, each as tall as what it holds, so Ground shows under them (#1141).
    const boxes = await chips.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ top: Math.round(r.top), height: r.height })))
    expect(new Set(boxes.map((b) => b.top)).size).toBe(3)
    expect(Math.max(...boxes.map((b) => b.height))).toBeLessThan(120)
    const ground = await look(page).grounds.boundingBox()
    const last = boxes.at(-1)!
    expect(ground!.y).toBeLessThan(last.top + last.height + 200)
  })

  test('a dark-only family stays dark, in a light window too', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    const l = look(page)
    await l.families.getByRole('button', { name: /^Dracula/ }).click()
    await expect.poll(() => saves(page)).toEqual([['codeTheme', 'dracula']])
    await expect(l.families.getByRole('button', { name: /^Dracula/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('Dracula has no light version, so it stays dark.')).toBeVisible()
    for (const name of ['Follow the app', 'Always dark', 'Always light']) await expect(l.grounds.getByRole('button', { name })).toBeDisabled()
    expect(await page.evaluate(() => ({ ...document.documentElement.dataset }))).toMatchObject({ codeTheme: 'dracula', codeGround: 'dark' })
    await expect(l.meta).toHaveText('Code · Dracula, JetBrains Mono, 13 px')
    expect(await background(l.code)).toBe('rgb(40, 42, 54)')
    // Back to Ink, which follows the light window again.
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(() => background(l.code)).toBe(PAPER)
    expect(await page.evaluate(() => document.documentElement.dataset.codeTheme ?? '')).toBe('')
    expect(await ground(page)).toBe('')
  })

  test('a family with both versions follows the window, and Always light holds its light one', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs({ codeTheme: 'gruvbox' }) } })
    const l = look(page)
    await expect(l.meta).toHaveText('Code · Gruvbox Light, JetBrains Mono, 13 px')
    expect(await background(l.code)).toBe('rgb(251, 241, 199)')
    await l.themes.getByRole('button', { name: 'Dark' }).click()
    await expect.poll(() => background(l.code)).toBe('rgb(40, 40, 40)')
    await expect(l.meta).toHaveText('Code · Gruvbox Dark, JetBrains Mono, 13 px')
    await l.grounds.getByRole('button', { name: 'Always light' }).click()
    await expect.poll(() => background(l.code)).toBe('rgb(251, 241, 199)')
    await expect(l.meta).toHaveText('Code · Gruvbox Light, JetBrains Mono, 13 px')
    expect(await saves(page)).toEqual([
      ['theme', 'dark'],
      ['codeGround', 'light'],
    ])
  })

  test('the sample draws in the family chosen', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs({ codeTheme: 'nord' }) } })
    const keyword = look(page).keyword
    // Nord's keyword, made lighter to hold 4.5:1 on its washes.
    expect(await colour(keyword)).toBe('rgb(155, 187, 220)')
  })
})
