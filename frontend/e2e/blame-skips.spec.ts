import { expect, test, type Page } from '@playwright/test'
import { calls, events, open } from './support'

// Blame past the commits a project lists to skip (#1403): the switch, the marks on the lines they
// had a part in, and what's said about a list that can't all be used. The backend is stubbed.

const A = 'a'.repeat(40)
const F = 'f'.repeat(40)
const T = 1756000000
const line = (commit: string, text: string, more: object = {}) => ({ commit, author: commit === F ? 'Sam Ortiz' : 'Ana Cruz', time: T, summary: commit === F ? 'Run the formatter' : 'Add up the cart', line: text, origLine: 1, ...more })
const skipped = [line(A, 'function total() {'), line(A, '  let sum = 0', { past: true }), line(F, '', { added: true }), line(A, '}')]
const plain = [line(A, 'function total() {'), line(F, '  let sum = 0'), line(F, ''), line(A, '}')]
const list = (more: object = {}) => ({ commits: 1, files: ['.git-blame-ignore-revs'], problems: [], ...more })
const scenario = (skips: object | null = list()) => ({
  responses: { BlameNeeds: { partial: false, versions: 0, missing: [] }, BlameTrack: { versions: [], renamedFrom: '', workTree: false }, Blame: skipped, BlameSkips: skips, BlameSkipped: plain[1] },
  byArg: { Blame: { index: 3, answers: { true: skipped, false: plain } } },
})
const skip = (page: Page) => page.getByRole('button', { name: 'Skip commits' })
const marks = (page: Page) => page.locator('.skip-mark')
const shas = (page: Page) => page.locator('.body td.gutter .sha')

test('marks the lines a skipped commit had a part in, and only those', async ({ page }) => {
  await open(page, 'blame', scenario())
  await expect(skip(page)).toHaveAttribute('aria-pressed', 'true')
  await expect(skip(page)).toHaveAttribute('title', 'Skipping the 1 commit listed in .git-blame-ignore-revs')
  await expect(marks(page)).toHaveCount(2)
  await expect(page.locator('tr[data-line="2"]').getByRole('button', { name: 'Line 2: credited past a skipped commit. Say which' })).toBeVisible()
  await expect(page.locator('tr[data-line="3"]').getByRole('button', { name: 'Line 3: added by a skipped commit. Say which' })).toBeVisible()
  await expect(page.locator('tr[data-line="3"] .gutter')).toHaveText('fffffff skipped, nothing earlier')
})

test('a mark names the commit that was skipped', async ({ page }) => {
  await open(page, 'blame', scenario())
  const mark = page.getByRole('button', { name: /^Line 2:/ })
  await mark.click()
  const said = page.getByRole('status')
  await expect(said).toContainText('Line 2 was last changed by fffffff, “Run the formatter”, Sam Ortiz')
  await expect(said).toContainText('so the line is credited to who had it before.')
  expect(await calls(page, 'BlameSkipped')).toEqual([['/r', 'a.txt', '', 2]])
  await said.getByRole('button', { name: 'Show in graph' }).click()
  expect(await events(page, 'reveal')).toEqual([[F]])
  // The same mark again puts it away.
  await expect(mark).toHaveAttribute('aria-expanded', 'true')
  await mark.click()
  await expect(said).toHaveCount(0)

  // A line the commit added has it still, so there's nothing to look up.
  await page.getByRole('button', { name: /^Line 3:/ }).click()
  await expect(said).toContainText('Line 3 was added by fffffff')
  await expect(said).toContainText('there’s no earlier line to credit')
  expect(await calls(page, 'BlameSkipped')).toHaveLength(1)
})

test('the switch blames every commit, and is remembered', async ({ page }) => {
  await open(page, 'blame', scenario())
  await expect(shas(page)).toHaveText(['aaaaaaa', 'fffffff', 'aaaaaaa'])
  await skip(page).click()
  await expect(skip(page)).toHaveAttribute('aria-pressed', 'false')
  await expect(marks(page)).toHaveCount(0)
  await expect(page.locator('.mark-cell')).toHaveCount(0)
  await expect(page.locator('tr[data-line="2"] .gutter')).toContainText('Sam Ortiz')
  expect(await calls(page, 'Blame')).toEqual([
    ['/r', 'a.txt', '', true],
    ['/r', 'a.txt', '', false],
  ])

  await open(page, 'blame', scenario())
  await expect(skip(page)).toHaveAttribute('aria-pressed', 'false')
  await expect(marks(page)).toHaveCount(0)
  await skip(page).click()
  await expect(marks(page)).toHaveCount(2)
})

test('with no list there is no switch, no column and nothing said', async ({ page }) => {
  await open(page, 'blame', { ...scenario(list({ commits: 0, files: [] })), byArg: { Blame: { index: 3, answers: { true: plain } } } })
  await expect(shas(page)).toHaveCount(3)
  await expect(skip(page)).toHaveCount(0)
  await expect(page.locator('.mark-cell')).toHaveCount(0)
  await expect(page.getByRole('status')).toHaveCount(0)
})

test('a bad line in the list is named, and stays dismissed until it changes', async ({ page }) => {
  const bad = { file: '.git-blame-ignore-revs', kind: 'line', line: 3, text: '4be07c1' }
  await open(page, 'blame', scenario(list({ problems: [bad] })))
  const notice = page.getByRole('status').filter({ hasText: 'isn’t a full commit ID' })
  await expect(notice).toContainText('Line 3 of .git-blame-ignore-revs isn’t a full commit ID, so it’s left out: 4be07c1. The other commit listed is skipped.')
  await expect(notice.getByRole('button', { name: 'Open the list' })).toBeVisible()
  // With nothing skipped, what's wrong with the list doesn't matter.
  await skip(page).click()
  await expect(notice).toHaveCount(0)
  await skip(page).click()
  await notice.getByRole('button', { name: 'Dismiss' }).click()
  await expect(notice).toHaveCount(0)

  await open(page, 'blame', scenario(list({ problems: [bad] })))
  await expect(marks(page)).toHaveCount(2)
  await expect(notice).toHaveCount(0)
  await open(page, 'blame', scenario(list({ problems: [{ ...bad, line: 4 }] })))
  await expect(notice).toContainText('Line 4 of')
})
