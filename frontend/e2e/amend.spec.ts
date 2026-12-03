import { expect, test, type Page } from '@playwright/test'
import { calls, events, open } from './support'

// #1228: ticking Amend says which remote branches already have the commit, whose commit it is,
// and what it already holds; with no commit yet there's nothing to amend.
const id = 'a'.repeat(40)
const me = { name: 'Emily Carter', email: 'emily@tidewater.example' }
const tyler = { name: 'Tyler Brooks', email: 'tyler@tidewater.example' }
const change = (path: string, index: string, workTree: string) => ({ path, index, workTree, untracked: false, conflicted: false })
const lastFiles = [
  { status: 'M', path: 'src/tides.ts', added: 12, deleted: 3 },
  { status: 'A', path: 'docs/tides.md', added: 40, deleted: 0 },
]

interface Setup {
  oid?: string
  pushed?: string[] | null
  author?: { name: string; email: string }
  files?: unknown[]
  identity?: { name: string; email: string }
}
const panel = ({ oid = id, pushed = [], author = me, files = [change('src/units.js', 'M', '.')], identity = me }: Setup = {}) => ({
  head: 'main',
  responses: {
    WorkingTree: { status: { oid, head: 'main', upstream: 'origin/main', ahead: 0, behind: 0, files }, identity, signing: { enabled: false } },
    LastCommitMessage: 'Add the tide tables\n\nWith the harbour office times.\n',
    CommitDetail: {
      commit: { id, parents: ['b'.repeat(40)], author: { ...author, time: 1, tz: '+0000' }, committer: { ...author, time: 1, tz: '+0000' }, subject: 'Add the tide tables', body: '', trailers: [], signed: false },
      files: lastFiles,
      author,
      committer: author,
    },
    PushedHead: pushed,
    CommitChanges: 'c'.repeat(40),
  },
})

const amendBox = (page: Page) => page.getByRole('checkbox', { name: 'Amend' })
const note = (page: Page) => page.getByRole('note').filter({ hasText: 'force push' })
const identity = (page: Page) => page.locator('.identity')
const lastList = (page: Page) => page.getByRole('region', { name: 'Files in the last commit' })

async function tickAmend(page: Page) {
  await expect(amendBox(page)).toBeEnabled()
  await amendBox(page).check()
  await expect(page.getByRole('textbox', { name: 'Commit summary' })).toHaveValue('Add the tide tables')
}

test.describe('amending', () => {
  test('warns when a remote branch already has the last commit', async ({ page }) => {
    await open(page, 'workingTree', panel({ pushed: ['origin/main'] }))
    await tickAmend(page)
    await expect(note(page)).toHaveText('origin/main already has this commit. Amending makes a new one in its place, so pushing there will need a force push.')
    await expect(page.getByRole('button', { name: 'Amend pushed commit' })).toBeVisible()
    await expect(page.getByText("Ready to amend a commit that's already pushed.")).toBeVisible()
    // Unticked, the warning goes with it.
    await amendBox(page).uncheck()
    await expect(note(page)).toHaveCount(0)
  })

  test('names two remote branches', async ({ page }) => {
    await open(page, 'workingTree', panel({ pushed: ['origin/main', 'origin/release'] }))
    await tickAmend(page)
    await expect(note(page)).toContainText('origin/main and origin/release already have this commit.')
    await expect(note(page)).toContainText('so pushing to either will need a force push.')
  })

  test('counts the rest past the first, and names them all on hover', async ({ page }) => {
    await open(page, 'workingTree', panel({ pushed: ['origin/main', 'origin/release', 'upstream/main'] }))
    await tickAmend(page)
    await expect(note(page)).toContainText('origin/main and 2 more already have this commit.')
    await expect(note(page)).toContainText('so pushing to any of them will need a force push.')
    await expect(note(page)).toHaveAttribute('title', 'origin/main, origin/release, upstream/main')
  })

  test('says nothing of pushing for a commit only here', async ({ page }) => {
    await open(page, 'workingTree', panel({ pushed: [] }))
    // Nothing is asked until Amend is ticked.
    await expect(amendBox(page)).toBeEnabled()
    expect(await calls(page, 'PushedHead')).toEqual([])
    await tickAmend(page)
    await expect.poll(() => calls(page, 'PushedHead')).toEqual([['/r']])
    await expect(page.getByRole('button', { name: 'Amend commit', exact: true })).toBeVisible()
    await expect(page.getByText('Ready to amend the last commit.')).toBeVisible()
    await expect(note(page)).toHaveCount(0)
  })

  test('names the author of someone else’s commit', async ({ page }) => {
    await open(page, 'workingTree', panel({ author: tyler }))
    await expect(identity(page)).toContainText('as Emily Carter <emily@tidewater.example>')
    await tickAmend(page)
    await expect(identity(page)).toContainText("by Tyler Brooks · you'll be the committer")
    await expect(identity(page).locator('.who')).toHaveAttribute('title', 'Tyler Brooks <tyler@tidewater.example>')
    await amendBox(page).uncheck()
    await expect(identity(page)).toContainText('as Emily Carter')
  })

  test('keeps the usual line for your own commit, whatever the case of the address', async ({ page }) => {
    await open(page, 'workingTree', panel({ author: { name: 'Emily Carter', email: 'Emily@Tidewater.example' } }))
    await tickAmend(page)
    await expect(page.getByRole('region', { name: 'Files in the last commit' })).toBeVisible()
    await expect(identity(page)).toContainText('as Emily Carter <emily@tidewater.example>')
    await expect(identity(page)).not.toContainText('committer')
  })

  test('lists the files the last commit already holds, and opens one', async ({ page }) => {
    await open(page, 'workingTree', panel())
    await expect(lastList(page)).toHaveCount(0)
    await tickAmend(page)
    await expect(lastList(page)).toContainText('Last commit · already in · 2')
    const row = lastList(page).getByRole('button', { name: /tides\.ts/ })
    await expect(row).toContainText('+12')
    await expect(lastList(page).getByRole('button', { name: /tides\.md/ })).toBeVisible()
    // Read-only: no staging, stashing or discarding there.
    await expect(lastList(page).getByRole('checkbox')).toHaveCount(0)
    await expect(lastList(page).getByRole('button', { name: /^(Stage|Unstage|Stash|Discard)/ })).toHaveCount(0)
    await row.click()
    await expect.poll(() => events(page, 'open')).toEqual([[{ mode: 'commit', commit: id, file: 'src/tides.ts' }]])
    // What's newly staged is still its own list, under it.
    await expect(page.getByText('Staged · going in · 1')).toBeVisible()
    await amendBox(page).uncheck()
    await expect(lastList(page)).toHaveCount(0)
  })

  test('with nothing new, says only the message changes', async ({ page }) => {
    await open(page, 'workingTree', panel({ files: [] }))
    await expect(page.getByText('Nothing to commit: your working tree matches the last commit.')).toBeVisible()
    await tickAmend(page)
    await expect(page.getByText('Nothing new to add: amending rewrites only the message.')).toBeVisible()
    await expect(lastList(page)).toContainText('Last commit · already in · 2')
    await page.getByRole('button', { name: 'Amend commit', exact: true }).click()
    await expect.poll(() => calls(page, 'CommitChanges')).toEqual([['/r', 'Add the tide tables\n\nWith the harbour office times.', true]])
  })

  // #1230: undone from anywhere, an amend comes back as one, to make again.
  test('an undone amend comes back ticked, with its message', async ({ page }) => {
    const made = 'c'.repeat(40)
    const label = 'Amend “Add the tide tables”'
    const setup = panel()
    await open(page, 'workingTree', { ...setup, responses: { ...setup.responses, UndoState: { undo: label, redo: '', undoCommit: made, redoCommit: '' } } })
    await tickAmend(page)
    await page.getByRole('button', { name: 'Amend commit', exact: true }).click()
    await expect(page.getByRole('status')).toContainText('Committed ccccccc')
    await expect(amendBox(page)).not.toBeChecked()
    await expect(page.getByRole('textbox', { name: 'Commit summary' })).toHaveValue('')
    await page.evaluate(
      ([l, c]) => {
        const w = window as unknown as { __respond: (r: object) => void; __emit: (n: string, d: object) => void }
        w.__respond({ UndoState: { undo: '', redo: l, undoCommit: '', redoCommit: c } })
        w.__emit('undo:changed', { path: '/r' })
      },
      [label, made] as const,
    )
    await expect(amendBox(page)).toBeChecked()
    await expect(page.getByRole('textbox', { name: 'Commit summary' })).toHaveValue('Add the tide tables')
    await expect(page.getByRole('textbox', { name: 'Commit description' })).toHaveValue('With the harbour office times.')
    await expect(page.getByRole('button', { name: 'Amend commit', exact: true })).toBeEnabled()
    await expect(page.getByRole('status')).toHaveCount(0)
  })

  test('isn’t offered before the first commit', async ({ page }) => {
    await open(page, 'workingTree', panel({ oid: '', files: [{ ...change('README.md', 'A', '.') }] }))
    await expect(page.getByText('Staged · going in · 1')).toBeVisible()
    await expect(amendBox(page)).toBeDisabled()
    await expect(page.locator('label.form-check')).toHaveAttribute('title', "There's no commit to amend yet")
    expect(await calls(page, 'LastCommitMessage')).toEqual([])
    // Committing still works.
    await page.getByRole('textbox', { name: 'Commit summary' }).fill('First')
    await expect(page.getByRole('button', { name: 'Commit 1 file to main' })).toBeEnabled()
  })
})
