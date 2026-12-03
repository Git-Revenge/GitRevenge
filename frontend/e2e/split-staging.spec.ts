// #1233: hunks and lines could be staged, unstaged or discarded only in the Unified layout;
// Split said to switch. Now a bar under the split view does it for the change being read, F7's
// or the one clicked, and for the lines selected on either side.
import { expect, test, type Page } from '@playwright/test'
import { calls, open, type Scenario } from './support'

// 300 lines. Line 151 becomes two, and a line is added after line 250, so both changes are
// below the first screen and apart.
const oldLines = Array.from({ length: 300 }, (_, i) => `// tide table ${i + 1}`)
const metres = '// tide table 151, in metres'
const rounded = '// tide table 151, rounded'
const added = '// tide table 250b, added'
const newLines = [...oldLines.slice(0, 150), metres, rounded, ...oldLines.slice(151, 250), added, ...oldLines.slice(250)]
const text = (lines: string[]) => lines.map((l) => l + '\n').join('')
const side = (lines: string[]) => ({ exists: true, text: text(lines), size: text(lines).length })
const file = 'internal/tides/table.go'
const contents = { path: file, kind: 'text', old: side(oldLines), new: side(newLines) }
const diff = {
  blocks: [
    { oldStart: 150, oldEnd: 151, newStart: 150, newEnd: 152 },
    { oldStart: 250, oldEnd: 250, newStart: 251, newEnd: 252 },
  ],
  moves: [],
  renames: [],
  algorithm: 'histogram',
  engine: 'lines',
  language: 'Go',
  fallback: '',
  unparsed: false,
  added: 3,
  removed: 1,
}
const prefs = (ribbon: boolean) => ({ theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: 'git', cloneDir: '', zoom: 100, forgeColors: false, diffAlgorithm: '', diffRibbon: ribbon, diffMoves: true, diffCode: true, diffHideFormatting: false, languages: ['Go'] })

/** The file with only the first change, or only the second, made. */
const onlyFirst = text([...oldLines.slice(0, 150), metres, rounded, ...oldLines.slice(151)])
const onlySecond = text([...oldLines.slice(0, 250), added, ...oldLines.slice(250)])

async function openSplit(page: Page, mode: 'unstaged' | 'staged' | 'commit', { ribbon = true, ...scenario }: Scenario & { ribbon?: boolean } = {}) {
  await page.addInitScript(() => localStorage.setItem('gitrevenge.diffLayout', 'split'))
  const target = mode === 'commit' ? { mode, commit: 'c0ffee'.padEnd(40, '0'), file } : { mode, file }
  await open(page, 'diff', { commandKeys: true, diffTarget: target, ...scenario, responses: { FileDiff: { contents, diff }, Preferences: prefs(ribbon), ...scenario.responses } })
  await expect(where(page)).toHaveText('1 of 2')
}
const where = (page: Page) => page.getByRole('group', { name: 'What changed' }).locator('.where')
const bar = (page: Page) => page.locator('.stagebar')
/** A line of the new side, in either layout. */
const newLine = (page: Page, text: string) => page.locator('[data-side="new"] .cm-line, .cm-mergeViewEditor:nth-child(3) .cm-line').filter({ hasText: text }).first()

test('stages the change being read, and then the next, each alone', async ({ page }) => {
  await openSplit(page, 'unstaged')
  await expect(page.getByText('Switch to Unified')).toHaveCount(0)
  await expect(bar(page)).toContainText('Change 1 of 2')
  await bar(page).getByRole('button', { name: 'Stage change', exact: true }).click()
  await expect.poll(() => calls(page, 'SetStagedContent')).toEqual([['/r', file, text(oldLines), onlyFirst, '', '']])
  await page.keyboard.press('F7')
  await expect(bar(page)).toContainText('Change 2 of 2')
  await bar(page).getByRole('button', { name: 'Stage change', exact: true }).click()
  await expect.poll(async () => (await calls(page, 'SetStagedContent')).at(-1)?.[3]).toBe(onlySecond)
})

test('a click in a change makes it the one being read', async ({ page }) => {
  await openSplit(page, 'unstaged')
  // CodeMirror draws only the lines near what's in view.
  await page.locator('[data-side="new"] .cm-scroller').evaluate((el) => (el.scrollTop = (el.scrollHeight * 240) / 302))
  await newLine(page, added).click()
  await expect(where(page)).toHaveText('2 of 2')
  await expect(bar(page)).toContainText('Change 2 of 2')
})

test('Discard asks first, then takes only that change out of the working tree', async ({ page }) => {
  await openSplit(page, 'unstaged')
  await bar(page).getByRole('button', { name: 'Discard change' }).click()
  await expect(bar(page).getByRole('button', { name: 'Really discard?' })).toBeVisible()
  expect(await calls(page, 'SetWorkTreeContent')).toEqual([])
  await bar(page).getByRole('button', { name: 'Really discard?' }).click()
  // The first change taken out of the file as it is: the second stays.
  await expect.poll(() => calls(page, 'SetWorkTreeContent')).toEqual([['/r', file, text(newLines), onlySecond, '']])
})

test('stages one selected line of a change, and the rest of it stays unstaged', async ({ page }) => {
  await openSplit(page, 'unstaged')
  await newLine(page, rounded).click({ clickCount: 3 })
  await expect(bar(page)).toContainText('1 line selected')
  await bar(page).getByRole('button', { name: 'Stage lines' }).click()
  // The old line 151 stays, with only the selected line added after it.
  const one = text([...oldLines.slice(0, 151), rounded, ...oldLines.slice(151)])
  await expect.poll(() => calls(page, 'SetStagedContent')).toEqual([['/r', file, text(oldLines), one, '', '']])
})

test('selecting only unchanged lines leaves the change’s buttons, and Clear drops a selection', async ({ page }) => {
  await openSplit(page, 'unstaged')
  await newLine(page, '// tide table 149').click({ clickCount: 3 })
  await expect(bar(page)).toContainText('Change 1 of 2')
  await newLine(page, metres).click({ clickCount: 3 })
  await expect(bar(page)).toContainText('1 line selected')
  await bar(page).getByRole('button', { name: 'Clear' }).click()
  await expect(bar(page)).toContainText('Change 1 of 2')
})

test('a staged file unstages the change being read', async ({ page }) => {
  await openSplit(page, 'staged')
  await expect(bar(page).getByRole('button', { name: 'Stage change', exact: true })).toHaveCount(0)
  await bar(page).getByRole('button', { name: 'Unstage change', exact: true }).click()
  // The index without the first change: as it was, but for the second.
  await expect.poll(() => calls(page, 'SetStagedContent')).toEqual([['/r', file, text(newLines), onlySecond, '', '']])
})

test('a commit’s diff has nothing to stage', async ({ page }) => {
  await openSplit(page, 'commit')
  await expect(bar(page)).toHaveCount(0)
})

test('without the ribbon, it stages the same way', async ({ page }) => {
  await openSplit(page, 'unstaged', { ribbon: false })
  await expect(page.locator('.cm-mergeView')).toBeVisible()
  await bar(page).getByRole('button', { name: 'Stage change', exact: true }).click()
  await expect.poll(() => calls(page, 'SetStagedContent')).toEqual([['/r', file, text(oldLines), onlyFirst, '', '']])
})

test('after staging, the view stays where it was, not back at the top', async ({ page }) => {
  await openSplit(page, 'unstaged')
  const scroller = page.locator('[data-side="new"] .cm-scroller')
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(1000)
  const before = await scroller.evaluate((el) => el.scrollTop)
  const reads = (await calls(page, 'FileDiff')).length
  await bar(page).getByRole('button', { name: 'Stage change', exact: true }).click()
  // The reload builds the sides again; they come back to the same place.
  await expect.poll(async () => (await calls(page, 'FileDiff')).length).toBeGreaterThan(reads)
  await expect.poll(() => page.locator('[data-side="new"] .cm-scroller').evaluate((el) => el.scrollTop)).toBeGreaterThan(before - 40)
  expect(Math.abs((await page.locator('[data-side="new"] .cm-scroller').evaluate((el) => el.scrollTop)) - before)).toBeLessThan(40)
})
