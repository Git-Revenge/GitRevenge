import { expect, test, type Page } from '@playwright/test'
import { calls, events, open, type Scenario } from './support'

// #1238: the staged changes folded into an earlier commit, from its menu in the graph: a fixup!
// commit, then a rebase from its parent, after a preview of what it would do. The backend is
// stubbed; these check what's offered, what the preview says and what git is asked to do.

const id = (c: string | number) => String(c).repeat(40)
const short = (c: string | number) => id(c).slice(0, 7)
const file = (path: string, index: string, workTree: string) => ({ path, index, workTree, untracked: false, conflicted: false, submodule: false, added: 1, deleted: 0 })
const target = (over: object = {}) => ({ on: true, head: false, why: '', foldWhy: '', ...over })
const commit = (c: string | number, subject: string) => ({ id: id(c), subject, author: '', fixupOf: '' })

/** What PreviewFold says: commit 2 amended, the two after it written again. */
const forecast = (over: object = {}) => ({
  branch: 'main',
  commits: [commit(2, 'Commit 2'), commit(1, 'Commit 1'), commit(0, 'Commit 0')],
  commitCount: 3,
  fixups: 0,
  upToDate: false,
  stopsAt: '',
  stopsAtSubject: '',
  stopsAtNumber: 0,
  conflicts: [],
  incomplete: false,
  pushed: false,
  upstream: '',
  staged: 2,
  unstaged: true,
  ...over,
})

test.describe('from the graph', () => {
  test.use({ timezoneId: 'UTC' })
  const rows = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ index: i, col: 0, color: 0, up: i ? [{ from: 0, to: 0, color: 0 }] : [], down: [{ from: 0, to: 0, color: 0 }], width: 1, id: id(i), parents: 1, author: `Author ${i}`, authorTime: 1793500000 - i * 60, subject: `Commit ${i}` }))
  const view = (files: unknown[], more: Record<string, unknown> = {}, data = rows(6)): Scenario => ({
    current: 'main',
    toasts: true,
    graphData: data,
    responses: {
      Refs: [],
      CommitSignatures: [],
      CommitNotes: [],
      WorkingTree: { status: { files, oid: id(0) }, identity: { name: 'A', email: 'a@example.com' }, signing: { enabled: false } },
      FoldTarget: target(),
      PreviewFold: forecast(),
      FoldStaged: id(9),
      CommitFixup: id('f'),
      ...more,
    },
  })
  /** Right-clicks the commit at row i of the history, under the row of uncommitted changes. */
  async function rightClick(page: Page, i: number) {
    const box = (await page.locator('.scroller').boundingBox())!
    await page.mouse.click(box.x + 500, box.y + 52 + i * 52 + 26, { button: 'right' })
  }
  const fold = (page: Page) => page.getByRole('menuitem', { name: 'Fold the staged changes into this commit…' })

  test('with something staged, a commit offers the fold, previewed before it runs', async ({ page }) => {
    await open(page, 'repoView', view([file('src/cache.js', 'M', '.'), file('README.md', '.', 'M')]))
    await rightClick(page, 2)
    await expect(fold(page)).toBeVisible()
    expect((await calls(page, 'FoldTarget')).at(-1)).toEqual(['/r', id(2), ''])
    await fold(page).click()

    const dialog = page.getByRole('dialog', { name: `Fold the staged changes into ${short(2)}` })
    await expect(dialog.getByText('No conflicts expected')).toBeVisible()
    await expect(dialog.getByText('Amended, keeping its message, and the 2 commits after it written again')).toBeVisible()
    await expect(dialog.getByText('gets 2 staged files')).toBeVisible()
    await expect(dialog.getByText('Your unstaged changes are set aside while it runs, and put back after.')).toBeVisible()
    // A rebase's own choices aren't a fold's.
    await expect(dialog.getByText('Let me reorder, reword or drop commits first')).toHaveCount(0)
    expect((await calls(page, 'PreviewFold')).at(-1)).toEqual(['/r', id(2), ''])
    await dialog.getByRole('button', { name: `Fold into ${short(2)}` }).click()
    await expect.poll(() => calls(page, 'FoldStaged')).toEqual([['/r', id(2), '']])
    await expect(page.getByText(`Folded the staged changes into ${short(2)}.`)).toBeVisible()
    // What changed? compares with where the branch was, which FoldStaged says.
    await page.getByRole('button', { name: 'What changed?' }).click()
    await expect.poll(() => calls(page, 'VersionBase')).toContainEqual(['/r', 'main', '', id('9')])
  })

  test('a commit that can’t take them says why, and the fixup is still offered', async ({ page }) => {
    const why = 'There’s a merge after it, which rebasing the commits after it would flatten.'
    await open(page, 'repoView', view([file('src/cache.js', 'M', '.')], { FoldTarget: target({ foldWhy: why }) }))
    await rightClick(page, 3)
    await expect(fold(page)).toHaveAttribute('aria-disabled', 'true')
    await expect(fold(page)).toContainText(why)
    await page.getByRole('menuitem', { name: 'Commit the staged changes as a fixup for it' }).click()
    await expect.poll(() => calls(page, 'CommitFixup')).toEqual([['/r', id(3), '']])
    await expect(page.getByText(`Committed the staged changes as a fixup for ${short(3)}.`, { exact: false })).toBeVisible()
  })

  test('the branch’s stack parent goes with the question', async ({ page }) => {
    const ref = { name: 'refs/heads/main', short: 'main', kind: 'local', commit: id(0), head: true, upstream: '', ahead: 0, behind: 0, gone: false, stackParent: 'trunk' }
    await open(page, 'repoView', view([file('src/cache.js', 'M', '.')], { Refs: [ref] }))
    await rightClick(page, 2)
    await expect(fold(page)).toBeVisible()
    expect((await calls(page, 'FoldTarget')).at(-1)).toEqual(['/r', id(2), 'trunk'])
  })

  test('with nothing staged it isn’t asked about, and offers nothing', async ({ page }) => {
    await open(page, 'repoView', view([file('README.md', '.', 'M')]))
    await rightClick(page, 1)
    await expect(page.getByRole('menuitem', { name: 'Create branch here…' })).toBeVisible()
    await expect(fold(page)).toHaveCount(0)
    expect(await calls(page, 'FoldTarget')).toEqual([])
  })

  test('a merge isn’t asked about either', async ({ page }) => {
    const data = rows(6)
    data[2].parents = 2
    await open(page, 'repoView', view([file('src/cache.js', 'M', '.')], {}, data))
    await rightClick(page, 2)
    await expect(page.getByRole('menuitem', { name: /^Revert merge/ })).toBeVisible()
    await expect(fold(page)).toHaveCount(0)
    expect(await calls(page, 'FoldTarget')).toEqual([])
  })
})

test.describe('the preview', () => {
  const preview = (page: Page, more: Scenario = {}) =>
    open(page, 'previewDialog', { previewKind: 'fold', previewTarget: id('b'), previewLabel: short('b'), responses: { PreviewFold: forecast() }, ...more })

  test('staged changes that won’t apply to the commit are named before anything runs', async ({ page }) => {
    await preview(page, { responses: { PreviewFold: forecast({ stopsOnStaged: true, conflicts: [{ path: 'src/cache.js', places: 2, combinable: 0 }], unstaged: false }) } })
    const dialog = page.getByRole('dialog', { name: `Fold the staged changes into ${short('b')}` })
    await expect(dialog.getByText(`The staged changes won’t apply to ${short('b')} as it is: 1 file conflicts`)).toBeVisible()
    await expect(dialog.getByText('A commit after it changed the same lines.', { exact: false })).toBeVisible()
    await expect(dialog.getByText('abort to have the changes staged again', { exact: false })).toBeVisible()
    await expect(dialog.locator('li.stops')).toContainText('Commit 2')
    await expect(dialog.getByText('Your unstaged changes are set aside', { exact: false })).toHaveCount(0)
  })

  test('folding into the newest commit is an amend, and a pushed branch says it will need a force push', async ({ page }) => {
    await preview(page, { responses: { PreviewFold: forecast({ commits: [commit(2, 'Commit 2')], commitCount: 1, unstaged: false, pushed: true, upstream: 'origin/main' }) } })
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('Amended, keeping its message', { exact: true })).toBeVisible()
    await expect(dialog.getByText('This branch is already pushed')).toBeVisible()
    await expect(dialog.getByText('origin/main')).toBeVisible()
  })

  test('a fold that can’t be done here says why and offers only Close', async ({ page }) => {
    await preview(page, { failures: { PreviewFold: 'Finish the rebase in progress first.' } })
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('alert')).toHaveText('Finish the rebase in progress first.')
    await expect(dialog.getByRole('button', { name: /Fold into/ })).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Close' }).click()
    expect(await events(page, 'close')).toHaveLength(1)
    expect(await calls(page, 'FoldStaged')).toEqual([])
  })
})

test.describe('stopped on a conflict', () => {
  const idle = { operation: '', step: 0, total: 0, actions: [], conflicts: [], ours: '', theirs: '', commit: '', subject: '', origHead: '', written: [] }
  const stopped = {
    operation: 'rebase',
    step: 2,
    total: 3,
    actions: ['continue', 'skip', 'abort'],
    conflicts: ['src/cache.js'],
    ours: 'main',
    theirs: id('e'),
    commit: id('8'),
    subject: 'fixup! Cache the last reading',
    origHead: id('8'),
    written: [id('b')],
    foldInto: id('b'),
    foldFrom: id('9'),
  }

  test('the strip says it’s a fold, and aborting it has the changes staged again', async ({ page }) => {
    await open(page, 'operation', {
      graphRows: 3,
      responses: {
        Refs: [],
        CommitSignatures: [],
        CommitNotes: [],
        CommitRow: 0,
        WorkingTree: { status: { files: [] }, signing: { enabled: false }, identity: { name: 'A', email: 'a@example.com' } },
        RepoState: stopped,
        Bisect: null,
        UndoState: { undo: '', redo: '' },
      },
    })
    const strip = page.getByRole('status').filter({ hasText: /Folding/ })
    await expect(strip).toContainText(`Folding the staged changes into ${short('b')} on main`)
    await strip.getByRole('button', { name: 'Abort…' }).click()
    await expect(strip).toContainText(`main goes back to ${short(9)}, where it was, with the changes staged again. Your work on the conflicts is thrown away.`)
    await expect(strip).not.toContainText('already written again')
    await page.evaluate((r) => (window as unknown as { __respond: (r: object) => void }).__respond(r), { RepoState: idle })
    await strip.getByRole('button', { name: 'Abort the fold' }).click()
    await expect.poll(() => calls(page, 'RunOperationAction')).toEqual([['/r', 'abort']])
    await expect(page.getByText(`Fold aborted. main is back at ${short(9)}, with the changes staged again.`)).toBeVisible()
  })
})
