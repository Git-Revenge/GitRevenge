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
    themes: page.getByRole('group', { name: 'Theme', exact: true }),
  }
}

test('Ink follows the app by default: Ink Paper in a light window', async ({ page }) => {
  await open(page, 'settings', { responses: { Preferences: prefs() } })
  const l = look(page)
  await expect(l.families.getByRole('button', { name: 'Ink' })).toHaveAttribute('aria-pressed', 'true')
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
  // Ink is the only family until #1132; choosing it again saves nothing.
  await l.families.getByRole('button', { name: 'Ink' }).click()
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
  await expect(page.getByRole('status').filter({ hasText: 'Fonts, sizes and code colours: defaults in use.' })).toBeVisible()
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
      return { code: make('code-ground'), ink: make('ink-ground') }
    })
  expect(await both()).toEqual({ code: { paper: '#faf6ef', keyword: '#bd0057' }, ink: { paper: '#2a2220', keyword: '#f873a8' } })
  await look(page).grounds.getByRole('button', { name: 'Always dark' }).click()
  await expect.poll(both).toEqual({ code: { paper: '#2a2220', keyword: '#f873a8' }, ink: { paper: '#2a2220', keyword: '#f873a8' } })
})
