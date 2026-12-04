import { expect, test, type Page } from '@playwright/test'
import { calls, open } from './support'

// #1240: a submodule's row says which way its commit moved, read inside it, and its diff lists
// the commits between. Staging one a pull left behind would take back the pull's commits.

const file = (path: string, index: string, workTree: string, extra: object = {}) => ({ path, index, workTree, untracked: false, conflicted: false, submodule: true, ...extra })
const tree = (files: unknown[]) => ({ responses: { WorkingTree: { status: { files }, identity: { name: 'A', email: 'a@b' }, signing: { enabled: false } } } })
const list = (page: Page, side: 'Staged' | 'Unstaged') => page.getByRole('region', { name: `${side} files`, exact: true })
const row = (page: Page, side: 'Staged' | 'Unstaged', name: string) => list(page, side).locator('li', { has: page.locator('button.name', { hasText: name }) })

const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const side = (commit: string) => ({ exists: true, text: '', size: 0, submodule: true, commit })
const DAY = 86400
const commit = (n: number, subject: string) => ({ id: String(n).repeat(40), subject, author: 'Maya Okafor', when: Math.floor(Date.now() / 1000) - 2 * DAY })
const log = (over: object) => ({ move: { new: 0, back: 0 }, new: [], back: [], changed: 0, untracked: 0, ...over })
/** The unstaged diff of a submodule a.txt, from A to B, and what reading inside it says. */
const unstaged = (said: object | null) => ({ responses: { FileDiff: { contents: { path: 'a.txt', kind: 'submodule', old: side(A), new: side(B) }, diff: null }, SubmoduleLog: said } })

test('a submodule’s row says which way its commit moved', async ({ page }) => {
  await open(
    page,
    'workingTree',
    tree([
      file('tide', '.', 'M', { submoduleCommit: true, unstagedMove: { new: 3, back: 0 } }),
      file('moon', '.', 'M', { submoduleCommit: true, unstagedMove: { new: 0, back: 2 } }),
      file('reef', '.', 'M', { submoduleCommit: true, submoduleChanges: true, unstagedMove: { new: 1, back: 1 } }),
      file('kelp', '.', 'M', { submoduleCommit: true, unstagedMove: { new: 0, back: 0, unknown: 'missing' } }),
      file('gull', 'M', '.', { stagedMove: { new: 1, back: 0 } }),
    ]),
  )
  const note = (s: 'Staged' | 'Unstaged', name: string) => row(page, s, name).locator('.partly')
  await expect(note('Unstaged', 'tide')).toHaveText('submodule · 3 new commits')
  await expect(note('Unstaged', 'moon')).toHaveText('submodule · 2 commits back')
  await expect(note('Unstaged', 'reef')).toHaveText('submodule · 1 new, 1 back · changes inside')
  await expect(note('Unstaged', 'kelp')).toHaveText('submodule · commit changed')
  await expect(note('Staged', 'gull')).toHaveText('submodule · 1 new commit')
  // Its title says what staging one that's behind would do, and what to do instead.
  await expect(note('Unstaged', 'moon')).toHaveAttribute(
    'title',
    'A repository of its own. The commit checked out in it is 2 commits behind the one recorded here: recording it would take back those commits. Update, in its diff, checks out the one recorded.',
  )
  await expect(note('Unstaged', 'tide')).toHaveAttribute('title', 'A repository of its own. The commit checked out in it is 3 commits ahead of the one recorded here. Stage it to record it.')
  await expect(note('Staged', 'gull')).toHaveAttribute('title', 'The commit recorded for this submodule is staged. The staged one is 1 commit ahead of the one the last commit records.')
})

test.describe('a submodule’s diff', () => {
  test('lists the commits between, each way, and what isn’t committed in it', async ({ page }) => {
    await open(page, 'closingDiff', unstaged(log({ move: { new: 2, back: 1 }, new: [commit(1, 'Plot the tide'), commit(2, 'Read the gauge')], back: [commit(3, 'Drop the old chart')], changed: 2, untracked: 1 })))
    await expect.poll(() => calls(page, 'SubmoduleLog')).toEqual([['/r', 'a.txt', A, B, true]])
    const between = page.getByLabel('Commits between')
    await expect(between.getByRole('heading')).toHaveText([
      '2 new commits in the one checked out, not in the commit recorded here',
      '1 commit back in the commit recorded here, not in the one checked out',
    ])
    await expect(between.getByRole('listitem')).toHaveText([/^1111111\s*Plot the tide\s*Maya Okafor · 2 days ago$/, /^2222222\s*Read the gauge/, /^3333333\s*Drop the old chart/])
    await expect(page.getByText('Not committed in it: 2 changed files and 1 new file.')).toBeVisible()
    // On another line, not just behind: no Update.
    await expect(page.getByRole('button', { name: /^Update/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Open a.txt as a tab' })).toBeVisible()
  })

  test('behind the commit recorded, offers Update, and reads it again after', async ({ page }) => {
    await open(page, 'closingDiff', unstaged(log({ move: { new: 0, back: 2 }, back: [commit(1, 'Plot the tide'), commit(2, 'Read the gauge')] })))
    await expect(page.getByText('Staging it would take those commits back. Update checks out the commit recorded here, as after a pull.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Update a.txt' })).toHaveAttribute('title', 'Check out aaaaaaa, the commit recorded here')
    await page.getByRole('button', { name: 'Update a.txt' }).click()
    await expect.poll(() => calls(page, 'UpdateSubmodule')).toEqual([['/r', 'a.txt']])
    await expect.poll(async () => (await calls(page, 'SubmoduleLog')).length).toBe(2)
  })

  test('not checked out here: says so, and offers Update', async ({ page }) => {
    await open(page, 'closingDiff', unstaged(log({ move: { new: 0, back: 0, unknown: 'not-checked-out' } })))
    await expect(page.getByText('It isn’t checked out here, so the commits between can’t be read. Update checks it out at the commit recorded for it.')).toBeVisible()
    // Nothing there to open as a tab.
    await expect(page.getByRole('button', { name: 'Open a.txt as a tab' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Update a.txt' }).click()
    await expect.poll(() => calls(page, 'UpdateSubmodule')).toEqual([['/r', 'a.txt']])
  })

  test('without one of the commits: says to fetch in its tab', async ({ page }) => {
    await open(page, 'closingDiff', unstaged(log({ move: { new: 0, back: 0, unknown: 'missing' } })))
    await expect(page.getByText('Its repository hasn’t got both commits, so the commits between can’t be read. Fetch in its tab to bring them.')).toBeVisible()
    await expect(page.getByRole('button', { name: /^Update/ })).toHaveCount(0)
  })

  test('a long list says how many more', async ({ page }) => {
    const many = Array.from({ length: 100 }, (_, i) => ({ ...commit(1, `Commit ${i}`), id: i.toString(16).padStart(40, '0') }))
    await open(page, 'closingDiff', unstaged(log({ move: { new: 130, back: 0 }, new: many })))
    await expect(page.getByLabel('Commits between').getByRole('listitem')).toHaveCount(100)
    await expect(page.getByText('and 30 more')).toBeVisible()
  })

  test('in a commit, names the commits it moved between', async ({ page }) => {
    await open(page, 'diff', {
      diffTarget: { mode: 'commit', file: 'lib', commit: 'c0ffee'.padEnd(40, '0') },
      responses: { FileDiff: { contents: { path: 'lib', kind: 'submodule', old: side(A), new: side(B) }, diff: null }, SubmoduleLog: log({ move: { new: 1, back: 0 }, new: [commit(1, 'Plot the tide')] }) },
    })
    await expect.poll(async () => (await calls(page, 'SubmoduleLog')).map((c) => c.slice(2))).toEqual([[A, B, false]])
    await expect(page.getByLabel('Commits between').getByRole('heading')).toHaveText('1 new commit in the one this commit records, not in the one recorded before')
    await expect(page.getByText(/Not committed in it/)).toHaveCount(0)
  })
})

test('in a commit’s file list, a submodule says which way it moved, and offers no file diff', async ({ page }) => {
  const person = { name: 'Maya Okafor', email: 'maya@example.com', time: 1793500000 }
  const id = (n: number) => String(n).repeat(40)
  const detail = {
    commit: { id: id(1), subject: 'Move the tide tables', body: '', trailers: [], parents: [id(2)], author: person, committer: person },
    files: [
      { status: 'M', path: 'app.txt', added: 1, deleted: 1 },
      { status: 'M', path: 'lib', added: 0, deleted: 0, submodule: true, move: { new: 3, back: 0 } },
      { status: 'A', path: 'vendor/gauge', added: 0, deleted: 0, submodule: true },
      { status: 'M', path: 'maps', added: 0, deleted: 0, submodule: true, move: { new: 0, back: 0, unknown: 'not-checked-out' } },
    ],
  }
  await open(page, 'repoView', {
    graphRows: 3,
    responses: {
      Refs: [],
      ShowingHidden: false,
      Worktrees: [],
      CommitSignatures: [],
      CommitNotes: [],
      CommitDetail: detail,
      WorkingTree: { status: { files: [] }, signing: { enabled: false }, identity: { name: 'A', email: 'a@example.com' } },
    },
  })
  const details = page.getByRole('complementary', { name: 'Commit details' })
  await details.getByRole('tab', { name: 'Files' }).click()
  const lib = details.locator('button.file-row', { hasText: 'lib' })
  await expect(lib).toContainText('submodule · 3 new commits')
  await expect(lib).not.toContainText('+')
  await expect(details.locator('button.file-row', { hasText: 'gauge' })).toContainText('submodule')
  await lib.click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'Blame at this commit' })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Open lib as a tab' }).click()
  await expect.poll(() => calls(page, 'OpenRepo')).toContainEqual(['/r/lib'])

  // One that isn't checked out here: which way can't be read, and there's no tab to open.
  const maps = details.locator('button.file-row', { hasText: 'maps' })
  await expect(maps).toContainText('submodule · commit changed')
  await maps.click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'Copy path' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Open maps as a tab' })).toHaveCount(0)
})
