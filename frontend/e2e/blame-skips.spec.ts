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

// The file's versions: A wrote it, F ran the formatter, C changed a line after it.
test.describe('through time', () => {
  const C = 'c'.repeat(40)
  const v = (id: string, subject: string, author: string) => ({ id, author, time: T, subject, added: 1, removed: 1 })
  const texts: Record<string, [string, string]> = {
    [A]: ['', 'one\ntwo\n'],
    [F]: ['one\ntwo\n', '  one\ntwo\n'],
    [C]: ['  one\ntwo\n', '  one\nTWO\n'],
  }
  const block = (n: number) => ({ oldStart: n, oldEnd: n + 1, newStart: n, newEnd: n + 1 })
  const diff = (id: string, blocks: object[]) => ({
    contents: { path: 'a.txt', kind: 'text', old: { text: texts[id][0], exists: id !== A, size: 0 }, new: { text: texts[id][1], exists: true, size: 9 } },
    diff: { blocks, moves: [], renames: [], algorithm: 'myers', engine: 'lines', language: '', fallback: '', unparsed: false, added: 1, removed: 1 },
  })
  const row = (commit: string, text: string, more: object = {}) => line(commit, text, more)
  const track = (versions: object[]) => ({
    responses: {
      BlameNeeds: { partial: false, versions: 0, missing: [] },
      BlameTrack: { versions, renamedFrom: '', workTree: false, home: versions.length - 1, skipped: [F] },
      BlameSkips: list(),
      Blame: versions.length === 3 ? [row(A, '  one', { past: true }), row(C, 'TWO')] : [row(A, '  one', { past: true }), row(A, 'two')],
      BlameBlock: [{ id: F, author: 'Sam Ortiz', time: T, subject: 'Run the formatter', from: 1, to: 1, lines: [{ kind: '+', text: '  one' }], encoding: '' }],
      BlameStep: [row(A, 'two')],
    },
    byArg: { FileDiff: { index: 2, answers: { [A]: diff(A, [{ oldStart: 0, oldEnd: 0, newStart: 0, newEnd: 2 }]), [F]: diff(F, [block(0)]), [C]: diff(C, [block(1)]) } } },
  })
  const all = [v(A, 'Write it', 'Ana Cruz'), v(F, 'Run the formatter', 'Sam Ortiz'), v(C, 'Shout', 'Ana Cruz')]

  test('a skipped version is hollow on the track and says so, while skipping', async ({ page }) => {
    await open(page, 'blame', track(all))
    await expect(page.locator('.track .mark.skipped')).toHaveCount(1)
    await page.getByRole('button', { name: 'The version before' }).click()
    await expect(page.locator('.track .stop')).toContainText('skipped in blame')
    await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', /skipped in blame$/)
    // Back onto it, git is asked about the one line the version after changed.
    await expect.poll(() => calls(page, 'BlameStep')).toEqual([['/r', 'a.txt', F, [{ from: 2, to: 2 }], true]])
    await expect(marks(page)).toHaveCount(1)
    // Rewind lists it, as git log -L does, and says so too.
    await page.getByRole('button', { name: /^Rewind lines? 1/ }).click()
    await expect(page.locator('aside.block li')).toContainText('Run the formatter · Sam Ortiz · skipped in blame')
    await skip(page).click()
    await expect(page.locator('aside.block li')).not.toContainText('skipped in blame')
    await expect(page.locator('.track .mark.skipped')).toHaveCount(0)
    await expect(page.locator('.track .stop')).not.toContainText('skipped in blame')
  })

  test('stepping forward onto a skipped version asks git who had its lines', async ({ page }) => {
    await open(page, 'blame', track(all))
    const answer = (lines: object[]) => page.evaluate((l) => (window as unknown as { __respond: (r: object) => void }).__respond({ BlameStep: l }), lines)
    // The first version's neighbour isn't read yet, so git blames all of it.
    await answer([row(A, 'one'), row(A, 'two')])
    await page.getByRole('slider').press('Home')
    await expect(shas(page)).toHaveText(['aaaaaaa'])
    expect(await calls(page, 'BlameStep')).toEqual([['/r', 'a.txt', A, [], true]])
    // Forward from there, only the line the formatter changed, which isn't credited to it.
    await answer([row(A, '  one', { past: true })])
    await page.keyboard.press(']')
    await expect(marks(page)).toHaveCount(1)
    await expect(shas(page)).toHaveText(['aaaaaaa'])
    expect((await calls(page, 'BlameStep')).at(-1)).toEqual(['/r', 'a.txt', F, [{ from: 1, to: 1 }], true])
  })

  test('when the newest version is skipped, what it changed is still washed', async ({ page }) => {
    const s = track(all.slice(0, 2))
    await open(page, 'blame', { ...s, blameRev: F })
    await expect(marks(page)).toHaveCount(1)
    await expect(page.locator('tr[data-line="1"]')).toHaveClass(/changed/)
    await expect(page.locator('tr[data-line="2"]')).not.toHaveClass(/changed/)
  })
})
