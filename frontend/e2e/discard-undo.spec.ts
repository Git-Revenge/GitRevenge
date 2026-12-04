import { expect, test, type Page } from '@playwright/test'
import { calls, open } from './support'

// #1234: a discard keeps what it throws away. A toast says what went, from the Undo step the
// backend made, and its Undo brings it back while that's still the next step back.

const identity = { name: 'A', email: 'a@example.com' }
const tree = (files: unknown[]) => ({ status: { files }, identity, signing: { enabled: false } })
const change = (path: string, index: string, workTree: string, more: object = {}) => ({ path, index, workTree, untracked: false, conflicted: false, ...more })
const fresh = (path: string) => change(path, '?', '?', { untracked: true })
const toast = (page: Page) => page.getByRole('status').getByRole('group')
/** What the toolbar's Undo would do next. */
const next = (undo: string) => ({ undo, redo: '' })

async function discardRow(page: Page, name: string, label: string) {
  await page.getByText(name, { exact: true }).hover()
  await page.getByRole('button', { name: label }).click()
  await page.getByRole('button', { name: 'Yes', exact: true }).click()
}

test.describe('in the changes panel', () => {
  test('discarding a file says what went, and Undo brings it back', async ({ page }) => {
    const step = 'Discard changes to a.txt'
    await open(page, 'workingTree', { toasts: true, responses: { WorkingTree: tree([change('a.txt', '.', 'M'), change('b.txt', '.', 'M')]), DiscardFiles: step, UndoState: next(step) } })
    await discardRow(page, 'a.txt', 'Discard changes to a.txt')
    await expect.poll(() => calls(page, 'DiscardFiles')).toEqual([['/r', ['a.txt']]])
    await expect(toast(page)).toContainText('Discarded changes to a.txt.')
    await toast(page).getByRole('button', { name: 'Undo', exact: true }).click()
    await expect.poll(() => calls(page, 'Undo')).toEqual([['/r']])
    await expect(toast(page)).toHaveCount(0)
  })

  test('deleting a new file says it was deleted', async ({ page }) => {
    await open(page, 'workingTree', { toasts: true, responses: { WorkingTree: tree([fresh('notes.md')]), DiscardFiles: 'Delete notes.md' } })
    await discardRow(page, 'notes.md', 'Delete notes.md')
    await expect(toast(page)).toContainText('Deleted notes.md.')
  })

  test('Discard all… is one step, and says how many files went', async ({ page }) => {
    const step = 'Discard 3 files'
    await open(page, 'workingTree', { toasts: true, responses: { WorkingTree: tree([change('a.txt', '.', 'M'), change('b.txt', '.', 'M'), fresh('c.txt')]), DiscardFiles: step, UndoState: next(step) } })
    await page.getByRole('button', { name: 'Discard all…' }).click()
    await page.getByRole('button', { name: 'Yes', exact: true }).click()
    await expect(toast(page)).toContainText('Discarded 3 files.')
    await toast(page).getByRole('button', { name: 'Undo', exact: true }).click()
    await expect.poll(() => calls(page, 'Undo')).toEqual([['/r']])
  })

  test('after something else, Undo says so and leaves the history alone', async ({ page }) => {
    await open(page, 'workingTree', { toasts: true, responses: { WorkingTree: tree([change('a.txt', '.', 'M')]), DiscardFiles: 'Discard changes to a.txt', UndoState: next('Commit “Tide tables”') } })
    await discardRow(page, 'a.txt', 'Discard changes to a.txt')
    await toast(page).getByRole('button', { name: 'Undo', exact: true }).click()
    // The discard's own toast may still be on its way out.
    await expect(toast(page).filter({ hasText: 'Something else happened since' })).toBeVisible()
    expect(await calls(page, 'Undo')).toEqual([])
  })

  test('a discard with no step to undo shows no toast', async ({ page }) => {
    await open(page, 'workingTree', { toasts: true, responses: { WorkingTree: tree([change('a.txt', '.', 'M')]), DiscardFiles: '' } })
    await discardRow(page, 'a.txt', 'Discard changes to a.txt')
    await expect.poll(() => calls(page, 'DiscardFiles')).toHaveLength(1)
    await expect(toast(page)).toHaveCount(0)
  })
})

test('discarding a hunk from the diff says so, with Undo', async ({ page }) => {
  const side = (text: string) => ({ text, exists: true, size: text.length })
  const oneHunk = {
    contents: { kind: 'text', old: side('one\n'), new: side('one\ntwo\n') },
    diff: { blocks: [{ oldStart: 1, oldEnd: 1, newStart: 1, newEnd: 2 }], moves: [], algorithm: 'myers', added: 1, removed: 0 },
  }
  const step = 'Discard part of a.txt'
  await open(page, 'repoView', {
    graphRows: 3,
    toasts: true,
    responses: { Refs: [], CommitSignatures: [], WorkingTree: tree([change('a.txt', '.', 'M')]), FileDiff: oneHunk, SetWorkTreeContent: step, UndoState: next(step) },
  })
  await page.locator('.lists button.name', { hasText: 'a.txt' }).click()
  await page.getByRole('button', { name: 'Discard hunk' }).click()
  await page.getByRole('button', { name: 'Really discard?' }).click()
  await expect(toast(page)).toContainText('Discarded part of a.txt.')
  await toast(page).getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => calls(page, 'Undo')).toEqual([['/r']])
})
