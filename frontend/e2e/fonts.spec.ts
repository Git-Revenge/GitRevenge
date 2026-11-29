import { expect, test, type Page } from '@playwright/test'
import { branch, calls, open } from './support'

// #1118: the interface and code fonts. Each is the bundled font, the system's, or Another font…,
// named in a box and checked for when it's saved. A missing font is kept, and the default stays
// in use.

const prefs = (over: Record<string, unknown> = {}) => ({ theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: '/usr/bin/git', cloneDir: '', zoom: 100, textSize: 100, codeSize: 13, uiFont: '', codeFont: '', ...over })
const token = (page: Page, name: string) => page.evaluate((n) => document.documentElement.style.getPropertyValue(n), name)
const saves = async (page: Page) => (await calls(page, 'SetPreference')).map((c) => [c[1], (c[0] as Record<string, string>)[c[1] as string]])

// A font that's there on any computer: the handwriting font's file, served by the test and added
// to the page under a name of its own before anything runs.
const FOUND = 'Found Font 1118'
const MISSING = 'No Such Font 1118'
test.beforeEach(async ({ page }) => {
  // Relative to the frontend folder, where the tests run.
  await page.route('**/found-font-1118.woff2', (route) => route.fulfill({ path: 'node_modules/@fontsource-variable/caveat/files/caveat-latin-wght-normal.woff2', contentType: 'font/woff2' }))
  await page.addInitScript((name) => {
    const face = new FontFace(name, 'url(/found-font-1118.woff2)')
    document.fonts.add(face)
    void face.load()
  }, FOUND)
})
/** The mark beside a font that's there. */
const inUse = (page: Page) => page.getByText('In use', { exact: true })

test.describe('the font choices', () => {
  test('each row offers the default font, the system’s and another; the interface also every font that comes with the app', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    const ui = page.getByRole('combobox', { name: 'Interface font' })
    const code = page.getByRole('combobox', { name: 'Code font' })
    await expect(ui.locator('option')).toHaveText(['The theme’s (Fraunces)', 'Fraunces', 'Inter', 'Atkinson Hyperlegible', 'JetBrains Mono', /^The system’s/, 'Another font…'])
    await expect(ui.locator('optgroup')).toHaveAttribute('label', 'Comes with Git Revenge')
    await expect(code.locator('option')).toHaveText(['JetBrains Mono (default)', /^The system’s/, 'Another font…'])
    await expect(ui).toHaveValue('')
    await expect(code).toHaveValue('')
    await expect(page.getByRole('textbox', { name: 'Interface font name' })).toHaveCount(0)
  })

  test('the system’s font takes effect at once, saves that one setting, and Undo puts the default back', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    await page.getByRole('combobox', { name: 'Interface font' }).selectOption('system')
    await expect.poll(() => saves(page)).toEqual([['uiFont', 'system']])
    await expect.poll(() => token(page, '--font-ui')).toMatch(/system-ui.*, var\(--font-theme\)$/)
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).not.toMatch(/^"?Fraunces/)
    await expect(page.getByRole('status').filter({ hasText: 'Interface font: saved.' })).toBeVisible()
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByRole('combobox', { name: 'Interface font' })).toHaveValue('')
    await expect.poll(() => token(page, '--font-ui')).toBe('')
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"?Fraunces Variable/)
  })

  // #1147: a font that comes with the app is picked by its name, with no box and no check.
  test('a font that comes with the app takes effect at once, and Undo puts the theme’s back', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    const ui = page.getByRole('combobox', { name: 'Interface font' })
    await ui.selectOption('Inter')
    await expect.poll(() => saves(page)).toEqual([['uiFont', 'Inter']])
    await expect(ui).toHaveValue('Inter')
    await expect(page.getByRole('textbox', { name: 'Interface font name' })).toHaveCount(0)
    await expect.poll(() => token(page, '--font-ui')).toBe('"Inter Variable", system-ui, sans-serif, var(--font-theme)')
    // The font loads from the app itself.
    expect(await page.evaluate(async () => (await document.fonts.load('16px "Inter Variable"')).length)).toBeGreaterThan(0)
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"?Inter Variable/)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(ui).toHaveValue('')
    await expect.poll(() => token(page, '--font-ui')).toBe('')
  })

  test('a saved font that comes with the app shows as itself, not as a name typed in', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs({ uiFont: 'Atkinson Hyperlegible' }) } })
    await expect(page.getByRole('combobox', { name: 'Interface font' })).toHaveValue('Atkinson Hyperlegible')
    await expect(page.getByRole('textbox', { name: 'Interface font name' })).toHaveCount(0)
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('Another font… asks for a name, and a font that is there is in use', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    await page.getByRole('combobox', { name: 'Code font' }).selectOption('other')
    const box = page.getByRole('textbox', { name: 'Code font name' })
    await expect(box).toBeFocused()
    // Nothing is saved until there's a name.
    expect(await saves(page)).toEqual([])
    await box.fill(`  ${FOUND} `)
    await box.press('Tab')
    await expect.poll(() => saves(page)).toEqual([['codeFont', FOUND]])
    await expect(inUse(page)).toBeVisible()
    await expect(box).toHaveAttribute('aria-invalid', 'false')
    await expect.poll(() => token(page, '--font-code')).toBe(`"${FOUND}", var(--font-mono)`)
    // The interface font is left as it was.
    expect(await token(page, '--font-ui')).toBe('')
  })

  test('a font that isn’t there is kept, and the row says the default stays in use', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    await page.getByRole('combobox', { name: 'Interface font' }).selectOption('other')
    const box = page.getByRole('textbox', { name: 'Interface font name' })
    await box.fill(MISSING)
    await box.press('Enter')
    await expect.poll(() => saves(page)).toEqual([['uiFont', MISSING]])
    await expect(page.getByRole('alert').filter({ hasText: `${MISSING} isn’t on this computer, so Fraunces stays in use. Install it, or check the spelling.` })).toBeVisible()
    await expect(box).toHaveAttribute('aria-invalid', 'true')
    await expect(inUse(page)).toHaveCount(0)
    // The name leads, and the bundled font is what shows.
    await expect.poll(() => token(page, '--font-ui')).toBe(`"${MISSING}", var(--font-theme)`)
  })

  test('a saved font opens as Another font…, with its name and whether it’s there', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs({ uiFont: FOUND, codeFont: MISSING }) } })
    await expect(page.getByRole('combobox', { name: 'Interface font' })).toHaveValue('other')
    await expect(page.getByRole('textbox', { name: 'Interface font name' })).toHaveValue(FOUND)
    await expect(page.getByRole('combobox', { name: 'Code font' })).toHaveValue('other')
    await expect(page.getByRole('textbox', { name: 'Code font name' })).toHaveValue(MISSING)
    await expect(inUse(page)).toHaveCount(1)
    await expect(page.getByRole('alert').filter({ hasText: `${MISSING} isn’t on this computer, so JetBrains Mono stays in use.` })).toBeVisible()
  })

  test('back to the default from a named font', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs({ codeFont: MISSING }) } })
    await page.getByRole('combobox', { name: 'Code font' }).selectOption('')
    await expect.poll(() => saves(page)).toEqual([['codeFont', '']])
    await expect(page.getByRole('textbox', { name: 'Code font name' })).toHaveCount(0)
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect.poll(() => token(page, '--font-code')).toBe('')
  })

  test('a name that won’t save keeps what was typed, says why, and has the focus back', async ({ page }) => {
    const why = "A font's name can have letters, numbers, spaces and . _ ' & + ( ) -, up to 64 characters."
    await open(page, 'settings', { responses: { Preferences: prefs() }, failures: { SetPreference: why } })
    await page.getByRole('combobox', { name: 'Interface font' }).selectOption('other')
    const box = page.getByRole('textbox', { name: 'Interface font name' })
    await box.fill('Fira"; color: red')
    await box.press('Tab')
    await expect(page.getByRole('alert').filter({ hasText: why })).toBeVisible()
    await expect(box).toHaveValue('Fira"; color: red')
    await expect(box).toHaveAttribute('aria-invalid', 'true')
    await expect(box).toBeFocused()
    // Nothing reaches the page's styles.
    expect(await token(page, '--font-ui')).toBe('')
  })

  test('a search for typeface finds both rows', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    await page.getByRole('searchbox', { name: 'Search settings' }).fill('typeface')
    await expect(page.getByRole('combobox', { name: 'Interface font' })).toBeVisible()
    await expect(page.getByRole('combobox', { name: 'Code font' })).toBeVisible()
  })
})

test('the graph draws its words in the chosen interface font', async ({ page }) => {
  // Every font the canvases are given.
  await page.addInitScript(() => {
    const fonts: string[] = ((window as unknown as { __fonts: string[] }).__fonts = [])
    const d = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'font')!
    Object.defineProperty(CanvasRenderingContext2D.prototype, 'font', {
      get: d.get,
      set(v: string) {
        fonts.push(v)
        d.set!.call(this, v)
      },
    })
  })
  const id = (i: number) => String(i).padStart(40, '0')
  const graphData = Array.from({ length: 4 }, (_, i) => ({ index: i, col: 0, color: 0, up: i ? [{ from: 0, to: 0, color: 0 }] : [], down: [{ from: 0, to: 0, color: 0 }], width: 1, id: id(i), parents: 1, author: `Author ${i}`, authorTime: 1793500000 - i * 60, subject: `Commit ${i}` }))
  await open(page, 'graph', { graphData, responses: { Refs: [{ ...branch('main', { head: true }), commit: id(0) }], CommitSignatures: [], CommitNotes: [], Preferences: prefs({ uiFont: FOUND }) } })
  await expect(page.locator('.viewport canvas').first()).toBeVisible()
  await expect.poll(() => page.evaluate((found) => (window as unknown as { __fonts: string[] }).__fonts.some((f) => f.includes(`"${found}", "Fraunces Variable"`)), FOUND)).toBe(true)
})
