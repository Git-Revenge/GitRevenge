import { expect, test, type Locator, type Page } from '@playwright/test'
import { calls, open } from './support'

// #1117: Code text, 12 to 20px. File contents grow on their own, apart from the interface text,
// and a diff already open takes the new size in place: its lines, its line numbers and the ribbon.

const prefs = (over: Record<string, unknown> = {}) => ({ theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: '/usr/bin/git', cloneDir: '', zoom: 100, textSize: 100, codeSize: 13, forgeColors: false, diffAlgorithm: '', diffRibbon: true, diffMoves: true, ...over })
const scale = (page: Page) => page.evaluate(() => document.documentElement.style.getPropertyValue('--code-scale'))

test.describe('the Code text row', () => {
  test('starts at 13px, and + takes effect at once and saves that one setting', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    const group = page.getByRole('group', { name: 'Code text' })
    await expect(group).toContainText('13 px')
    await group.getByRole('button', { name: 'Larger code text' }).click()
    await expect(group).toContainText('14 px')
    await expect.poll(async () => (await calls(page, 'SetPreference')).map((c) => [c[1], (c[0] as { codeSize: number }).codeSize])).toEqual([['codeSize', 14]])
    await expect.poll(() => scale(page)).toBe(String(14 / 13))
    await expect(page.getByRole('status').filter({ hasText: 'Code text: saved.' })).toBeVisible()
    // The interface's own words stay as they were.
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ui-scale').trim())).toBe('1')
  })

  test('Undo goes back to the size before', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs({ codeSize: 16 }) } })
    const group = page.getByRole('group', { name: 'Code text' })
    await group.getByRole('button', { name: 'Smaller code text' }).click()
    await expect(group).toContainText('15 px')
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(group).toContainText('16 px')
    await expect.poll(() => scale(page)).toBe(String(16 / 13))
  })

  test('stops at 20px and at 12px', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs({ codeSize: 19 }) } })
    const group = page.getByRole('group', { name: 'Code text' })
    const larger = group.getByRole('button', { name: 'Larger code text' })
    const smaller = group.getByRole('button', { name: 'Smaller code text' })
    await larger.click()
    await expect(group).toContainText('20 px')
    await expect(larger).toBeDisabled()
    await expect(smaller).toBeEnabled()
    for (let n = 19; n >= 12; n--) {
      await smaller.click()
      await expect(group).toContainText(`${n} px`)
    }
    await expect(smaller).toBeDisabled()
    await expect(larger).toBeEnabled()
    expect((await calls(page, 'SetPreference')).map((c) => (c[0] as { codeSize: number }).codeSize).at(-1)).toBe(12)
  })

  test('the default size sets nothing', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs({ codeSize: 14 }) } })
    await page.getByRole('group', { name: 'Code text' }).getByRole('button', { name: 'Smaller code text' }).click()
    await expect.poll(() => scale(page)).toBe('')
  })

  test('a search for monospace finds it', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    await page.getByRole('searchbox', { name: 'Search settings' }).fill('monospace')
    await expect(page.getByRole('group', { name: 'Code text' })).toBeVisible()
    await expect(page.getByRole('group', { name: 'Interface text' })).toHaveCount(0)
  })
})

// A file with one change partway down and a long tail, open in a diff with Settings over it.
const tail = Array.from({ length: 60 }, (_, i) => `// tide table ${i}`)
const oldLines = ['package tides', '', 'func forecast(at time.Time) Tide {', '\treadings := fetch(at)', '\treturn predict(readings)', '}', '', ...tail]
const newLines = ['package tides', '', 'func forecast(when time.Time) Tide {', '\treadings := fetch(when)', '\tlog.Printf("forecast for %v", when)', '\treturn predict(readings)', '}', '', ...tail]
const text = (lines: string[]) => lines.map((l) => l + '\n').join('')
const side = (lines: string[]) => ({ exists: true, text: text(lines), size: text(lines).length })
const fileDiff = {
  contents: { path: 'internal/tides/forecast.go', kind: 'text', old: side(oldLines), new: side(newLines) },
  diff: { blocks: [{ oldStart: 2, oldEnd: 4, newStart: 2, newEnd: 5 }], moves: [], algorithm: 'histogram', added: 3, removed: 2 },
}

async function openDiff(page: Page, layout: 'unified' | 'split', over: Record<string, unknown> = {}, withSettings = true) {
  await page.addInitScript((l) => localStorage.setItem('gitrevenge.diffLayout', l), layout)
  await open(page, 'diff', { withSettings, responses: { FileDiff: fileDiff, Preferences: prefs(over) } })
}

const box = async (l: Locator) => (await l.boundingBox())!

/** Steps the Code text row to `size` from 13. */
async function stepTo(page: Page, size: number) {
  const group = page.getByRole('group', { name: 'Code text' })
  for (let n = 14; n <= size; n++) {
    await group.getByRole('button', { name: 'Larger code text' }).click()
    await expect(group).toContainText(`${n} px`)
  }
}

test.describe('a diff already open', () => {
  test('in Split, its lines, line numbers and ribbon take the new size', async ({ page }) => {
    await openDiff(page, 'split')
    const side = page.locator('[data-side="new"]')
    const line = side.locator('.cm-line').nth(10)
    await expect(line).toHaveText('// tide table 2')
    const before = await box(line)
    // Its fill, without the outline it has as the change being read: the diff opens at it.
    const band = page.locator('svg.gap g.band path.fill').first()
    await expect(band).toBeAttached()
    // The change's band runs from its first line down to its last new one (lines 3 to 5).
    const spans = async () => {
      const b = await box(band)
      const first = await box(side.locator('.cm-line').nth(2))
      const last = await box(side.locator('.cm-line').nth(4))
      return Math.max(Math.abs(b.y - first.y), Math.abs(b.y + b.height - (last.y + last.height)))
    }
    expect(await spans()).toBeLessThan(3)

    await stepTo(page, 20)
    await expect.poll(async () => parseFloat(await line.evaluate((el) => getComputedStyle(el).fontSize))).toBe(20)
    // The lines are measured again: each is taller, and the line numbers keep beside them.
    await expect.poll(async () => (await box(line)).height).toBeCloseTo((before.height * 20) / 13, 0)
    const number = side.locator('.cm-lineNumbers .cm-gutterElement').filter({ hasText: /^11$/ })
    await expect.poll(async () => Math.abs((await box(number)).y - (await box(line)).y)).toBeLessThan(1)
    // The ribbon is drawn again to the taller lines.
    await expect.poll(spans).toBeLessThan(3)
  })

  test('in Unified, its lines take the new size', async ({ page }) => {
    await openDiff(page, 'unified')
    const code = page.locator('.unified')
    await expect(code).toBeVisible()
    await stepTo(page, 16)
    await expect.poll(async () => parseFloat(await code.evaluate((el) => getComputedStyle(el).fontSize))).toBe(16)
  })

  test('the interface text size leaves code as it is, and the code size leaves the interface', async ({ page }) => {
    await openDiff(page, 'unified', { textSize: 125, codeSize: 15 }, false)
    const code = page.locator('.unified')
    await expect(code).toBeVisible()
    expect(parseFloat(await code.evaluate((el) => getComputedStyle(el).fontSize))).toBe(15)
    expect(parseFloat(await page.evaluate(() => getComputedStyle(document.body).fontSize))).toBe(17.5)
  })
})
