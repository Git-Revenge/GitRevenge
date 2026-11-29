import { expect, test, type Locator, type Page } from '@playwright/test'
import { calls, open } from './support'

// #1119: a sample of the fonts and sizes in use, under their rows in Settings › Look, following
// each change at once; and Use defaults, which puts all four back with one Undo.

const prefs = (over: Record<string, unknown> = {}) => ({ theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: '/usr/bin/git', cloneDir: '', zoom: 100, textSize: 100, codeSize: 13, uiFont: '', codeFont: '', codeTheme: '', codeGround: '', ...over })
const saves = async (page: Page) => (await calls(page, 'SetPreference')).map((c) => [c[1], (c[0] as Record<string, unknown>)[c[1] as string]])
const px = (l: Locator) => l.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
const family = (l: Locator) => l.evaluate((el) => getComputedStyle(el).fontFamily)

const FOUND = 'Found Font 1119'
const MISSING = 'No Such Font 1119'
test.beforeEach(async ({ page }) => {
  // A font that's there on any computer: the handwriting font's file, served by the test under a
  // name of its own. Relative to the frontend folder, where the tests run.
  await page.route('**/found-font-1119.woff2', (route) => route.fulfill({ path: 'node_modules/@fontsource-variable/caveat/files/caveat-latin-wght-normal.woff2', contentType: 'font/woff2' }))
  await page.addInitScript((name) => {
    const face = new FontFace(name, 'url(/found-font-1119.woff2)')
    document.fonts.add(face)
    void face.load()
  }, FOUND)
})

function sample(page: Page) {
  const ui = page.getByTestId('sample-ui')
  const code = page.getByTestId('sample-code')
  return {
    group: page.getByRole('group', { name: 'Sample of the fonts, sizes and code colours' }),
    ui,
    uiMeta: ui.locator('.sample-meta'),
    subject: ui.getByText('Calibrate the tide gauge before the spring run'),
    code,
    codeMeta: code.locator('.sample-meta'),
    lines: code.locator('.sample-lines'),
  }
}

test.describe('the sample', () => {
  test('shows the interface and a diff as they are', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    const s = sample(page)
    await expect(s.group).toBeVisible()
    await expect(s.uiMeta).toHaveText('Interface · Fraunces, Default')
    await expect(s.codeMeta).toHaveText('Code · Ink Paper, JetBrains Mono, 13 px')
    await expect(s.ui).toContainText('Sarah Lind · 3f9c2e1')
    await expect(s.lines).toContainText('return g.Reset("spring run")')
    expect(await px(s.subject)).toBe(15)
    expect(await px(s.lines)).toBe(13)
    expect(await family(s.subject)).toMatch(/^"?Fraunces Variable/)
    expect(await family(s.lines)).toMatch(/^"?JetBrains Mono Variable/)
    await expect(page.getByRole('button', { name: 'Use defaults' })).toBeDisabled()
  })

  test('follows the interface text size, and leaves the code', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    const s = sample(page)
    await page.getByRole('group', { name: 'Interface text' }).getByRole('button', { name: 'Largest' }).click()
    await expect(s.uiMeta).toHaveText('Interface · Fraunces, Largest')
    await expect.poll(() => px(s.subject)).toBe(18.75)
    expect(await px(s.lines)).toBe(13)
  })

  test('follows the code text size, and leaves the interface', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    const s = sample(page)
    const larger = page.getByRole('group', { name: 'Code text' }).getByRole('button', { name: 'Larger code text' })
    await larger.click()
    await larger.click()
    await expect(s.codeMeta).toHaveText('Code · Ink Paper, JetBrains Mono, 15 px')
    await expect.poll(() => px(s.lines)).toBe(15)
    expect(await px(s.subject)).toBe(15)
  })

  test('follows the interface font', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    const s = sample(page)
    await page.getByRole('combobox', { name: 'Interface font' }).selectOption('system')
    await expect(s.uiMeta).not.toHaveText(/Fraunces/)
    await expect(s.uiMeta).toHaveText(/^Interface · .+, Default$/)
    await expect.poll(() => family(s.subject)).not.toMatch(/^"?Fraunces/)
    expect(await family(s.lines)).toMatch(/^"?JetBrains Mono Variable/)
  })

  test('follows the code font, and a missing one shows the default standing in', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    const s = sample(page)
    await page.getByRole('combobox', { name: 'Code font' }).selectOption('other')
    const box = page.getByRole('textbox', { name: 'Code font name' })
    await box.fill(FOUND)
    await box.press('Enter')
    await expect(s.codeMeta).toHaveText(`Code · Ink Paper, ${FOUND}, 13 px`)
    await expect.poll(() => family(s.lines)).toMatch(new RegExp(`^"${FOUND}"`))
    await box.fill(MISSING)
    await box.press('Enter')
    await expect(page.getByRole('alert').filter({ hasText: `${MISSING} isn’t on this computer` })).toBeVisible()
    await expect(s.codeMeta).toHaveText('Code · Ink Paper, JetBrains Mono, 13 px')
  })
})

test.describe('Use defaults', () => {
  const changed = prefs({ textSize: 125, codeSize: 16, uiFont: 'system', codeFont: MISSING })

  test('puts all four back at once, and one Undo brings them all back', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: changed } })
    const s = sample(page)
    await expect(s.codeMeta).toHaveText('Code · Ink Paper, JetBrains Mono, 16 px')
    const use = page.getByRole('button', { name: 'Use defaults' })
    await expect(use).toBeEnabled()
    await use.click()
    await expect.poll(() => saves(page)).toEqual([
      ['textSize', 100],
      ['codeSize', 13],
      ['uiFont', ''],
      ['codeFont', ''],
    ])
    await expect(page.getByRole('status').filter({ hasText: 'Theme, fonts, sizes and code colours: defaults in use.' })).toBeVisible()
    await expect(s.uiMeta).toHaveText('Interface · Fraunces, Default')
    await expect(s.codeMeta).toHaveText('Code · Ink Paper, JetBrains Mono, 13 px')
    await expect(page.getByRole('group', { name: 'Interface text' }).getByRole('button', { name: 'Default' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('combobox', { name: 'Interface font' })).toHaveValue('')
    await expect(page.getByRole('combobox', { name: 'Code font' })).toHaveValue('')
    await expect(page.getByRole('textbox', { name: 'Code font name' })).toHaveCount(0)
    for (const t of ['--ui-scale', '--code-scale', '--font-ui', '--font-code']) expect(await page.evaluate((n) => document.documentElement.style.getPropertyValue(n), t)).toBe('')
    await expect(use).toBeDisabled()

    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Theme, fonts, sizes and code colours: put back.' })).toBeVisible()
    await expect.poll(async () => (await saves(page)).slice(4)).toEqual([
      ['textSize', 125],
      ['codeSize', 16],
      ['uiFont', 'system'],
      ['codeFont', MISSING],
    ])
    await expect(page.getByRole('group', { name: 'Interface text' }).getByRole('button', { name: 'Largest' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('group', { name: 'Code text' })).toContainText('16 px')
    await expect(page.getByRole('combobox', { name: 'Interface font' })).toHaveValue('system')
    await expect(page.getByRole('textbox', { name: 'Code font name' })).toHaveValue(MISSING)
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--ui-scale'))).toBe('1.25')
    await expect(use).toBeEnabled()
  })

  test('saves only what isn’t the default already', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs({ codeSize: 18 }) } })
    await page.getByRole('button', { name: 'Use defaults' }).click()
    await expect.poll(() => saves(page)).toEqual([['codeSize', 13]])
  })

  test('closes a font name box left empty', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    await page.getByRole('combobox', { name: 'Interface font' }).selectOption('other')
    await expect(page.getByRole('textbox', { name: 'Interface font name' })).toBeVisible()
    const use = page.getByRole('button', { name: 'Use defaults' })
    await expect(use).toBeEnabled()
    await use.click()
    await expect(page.getByRole('textbox', { name: 'Interface font name' })).toHaveCount(0)
    await expect(page.getByRole('combobox', { name: 'Interface font' })).toHaveValue('')
    expect(await saves(page)).toEqual([])
  })
})
