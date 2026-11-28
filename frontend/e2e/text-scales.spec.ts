// #1115: the interface's words follow --ui-scale and --font-ui; file contents follow
// --code-scale and --font-code, and the labels around them stay with the interface.
import { expect, test, type Page } from '@playwright/test'
import { open } from './support'

const oldLines = ['package tides', '', 'func forecast() {}']
const newLines = ['package tides', '', 'func forecast(n int) {}']
const text = (l: string[]) => l.map((x) => x + '\n').join('')
const side = (l: string[]) => ({ exists: true, text: text(l), size: text(l).length })
const diff = { blocks: [{ oldStart: 2, oldEnd: 3, newStart: 2, newEnd: 3 }], moves: [], renames: [], algorithm: 'myers', engine: 'lines', language: '', fallback: '', unparsed: false, added: 1, removed: 1 }
const prefs = { theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: 'git', cloneDir: '', zoom: 100, diffAlgorithm: '', diffRibbon: true, diffMoves: true, diffCode: false, diffHideFormatting: false, languages: [] }

/** Sets one of the root's text properties, as the settings will. */
const setRoot = (page: Page, name: string, value: string) => page.evaluate(([n, v]) => document.documentElement.style.setProperty(n, v), [name, value])
const size = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
const family = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).fontFamily)

async function openDiff(page: Page) {
  await page.addInitScript(() => localStorage.setItem('gitrevenge.diffLayout', 'unified'))
  await open(page, 'diff', { responses: { Preferences: prefs, FileDiff: { contents: { path: 'tides.go', kind: 'text', old: side(oldLines), new: side(newLines) }, diff } } })
  await expect(page.locator('.unified td.code').first()).toBeVisible()
}

test('nothing changes at the default scales', async ({ page }) => {
  await openDiff(page)
  expect(await size(page, '.unified td.code')).toBe(13)
  expect(await size(page, 'body')).toBe(14)
})

test('the interface scale grows the interface and leaves code alone', async ({ page }) => {
  await openDiff(page)
  await setRoot(page, '--ui-scale', '1.25')
  expect(await size(page, 'body')).toBe(17.5)
  expect(await size(page, '.unified td.code')).toBe(13)
})

test('the code scale grows file contents and leaves the interface alone', async ({ page }) => {
  await openDiff(page)
  await setRoot(page, '--code-scale', String(16 / 13))
  expect(await size(page, '.unified td.code')).toBeCloseTo(16, 1)
  expect(await size(page, 'body')).toBe(14)
})

test('the fonts follow their own tokens', async ({ page }) => {
  await openDiff(page)
  await setRoot(page, '--font-ui', 'Georgia, serif')
  await setRoot(page, '--font-code', '"Courier New", monospace')
  expect(await family(page, 'body')).toContain('Georgia')
  expect(await family(page, '.unified td.code')).toContain('Courier New')
})
