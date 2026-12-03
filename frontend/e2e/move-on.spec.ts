import { expect, test, type Page } from '@playwright/test'
import { calls, open } from './support'

// #1231: staging, unstaging or discarding the last of a file's changes from its diff left the
// diff on a file with nothing to show, and the lists caught up only when the file watcher
// reported the change. Now the diff moves on to the next file in that list, and the lists read
// the change at once: the harness has no watcher, so a list that changes at all shows that.

const identity = { name: 'A', email: 'a@example.com' }
const tree = (files: unknown[]) => ({ status: { files }, identity, signing: { enabled: false } })
/** A changed file, with git's letters for the index and the work tree, '.' for no change. */
const change = (path: string, index: string, workTree: string) => ({ path, index, workTree, untracked: false, conflicted: false })
const side = (text: string) => ({ text, exists: true, size: text.length })
/** Every file's diff here: a line added, in one hunk. */
const oneHunk = {
  contents: { kind: 'text', old: side('one\n'), new: side('one\ntwo\n') },
  diff: { blocks: [{ oldStart: 1, oldEnd: 1, newStart: 1, newEnd: 2 }], moves: [], algorithm: 'myers', added: 1, removed: 0 },
}
const scenario = (files: unknown[]) => ({ graphRows: 3, responses: { Refs: [], CommitSignatures: [], WorkingTree: tree(files), FileDiff: oneHunk } })

/** What git will say after the next write: the stub doesn't work it out. */
const willBe = (page: Page, files: unknown[]) => page.evaluate((t) => (window as unknown as { __respond: (r: object) => void }).__respond({ WorkingTree: t }), tree(files))
const row = (page: Page, name: string) => page.locator('.lists button.name', { hasText: name })
const shown = (page: Page) => page.locator('.view-head .view-file')
const sideShown = (page: Page) => page.locator('.view-head .view-badge')

async function openDiff(page: Page, files: unknown[], name: string) {
  await open(page, 'repoView', scenario(files))
  await row(page, name).click()
  await expect(shown(page)).toHaveText(name)
}

test.describe('when the last of a file’s changes leaves its list', () => {
  test('staging it opens the next unstaged file', async ({ page }) => {
    await openDiff(page, [change('a.txt', '.', 'M'), change('b.txt', '.', 'M'), change('c.txt', '.', 'M')], 'a.txt')
    await willBe(page, [change('a.txt', 'M', '.'), change('b.txt', '.', 'M'), change('c.txt', '.', 'M')])
    await page.getByRole('button', { name: 'Stage hunk' }).click()
    await expect(shown(page)).toHaveText('b.txt')
    await expect(sideShown(page)).toHaveText('Unstaged')
    await expect(page.getByText('Staged · going in · 1')).toBeVisible()
  })

  test('the last in the list moves to the one before', async ({ page }) => {
    await openDiff(page, [change('a.txt', '.', 'M'), change('b.txt', '.', 'M')], 'b.txt')
    await willBe(page, [change('a.txt', '.', 'M'), change('b.txt', 'M', '.')])
    await page.getByRole('button', { name: 'Stage hunk' }).click()
    await expect(shown(page)).toHaveText('a.txt')
  })

  test('with none left, it goes back to the graph', async ({ page }) => {
    await openDiff(page, [change('a.txt', '.', 'M')], 'a.txt')
    await willBe(page, [change('a.txt', 'M', '.')])
    await page.getByRole('button', { name: 'Stage hunk' }).click()
    await expect(shown(page)).toHaveCount(0)
    await expect(page.getByRole('grid', { name: 'Commit history' })).toBeVisible()
  })

  test('unstaging it opens the next staged file', async ({ page }) => {
    await openDiff(page, [change('a.txt', 'M', '.'), change('b.txt', 'M', '.')], 'a.txt')
    await expect(sideShown(page)).toHaveText('Staged')
    await willBe(page, [change('a.txt', '.', 'M'), change('b.txt', 'M', '.')])
    await page.getByRole('button', { name: 'Unstage hunk' }).click()
    await expect(shown(page)).toHaveText('b.txt')
    await expect(sideShown(page)).toHaveText('Staged')
  })

  test('discarding it opens the next file', async ({ page }) => {
    await openDiff(page, [change('a.txt', '.', 'M'), change('b.txt', '.', 'M')], 'a.txt')
    await willBe(page, [change('b.txt', '.', 'M')])
    await page.getByRole('button', { name: 'Discard hunk' }).click()
    await page.getByRole('button', { name: 'Really discard?' }).click()
    await expect(shown(page)).toHaveText('b.txt')
  })
})

// Git status shares its moment with every view's other reads on the same change, so it can be
// a second behind the diff's own reload.
test('the diff moves on as soon as its reload has nothing left, before the lists catch up', async ({ page }) => {
  await openDiff(page, [change('a.txt', '.', 'M'), change('b.txt', '.', 'M')], 'a.txt')
  // The lists stay as they were: only the diff's reload knows the hunk went.
  const spent = { contents: { kind: 'text', old: side('one\ntwo\n'), new: side('one\ntwo\n') }, diff: { blocks: [], moves: [], algorithm: 'myers', added: 0, removed: 0 } }
  await page.evaluate((d) => (window as unknown as { __respond: (r: object) => void }).__respond({ FileDiff: d }), spent)
  await page.getByRole('button', { name: 'Stage hunk' }).click()
  await expect(shown(page)).toHaveText('b.txt')
  await expect(page.getByText('Unstaged · not yet · 2')).toBeVisible()
})

test('a file with changes left stays open, and the lists show what was staged at once', async ({ page }) => {
  await openDiff(page, [change('a.txt', '.', 'M'), change('b.txt', '.', 'M')], 'a.txt')
  const reads = (await calls(page, 'WorkingTree')).length
  await willBe(page, [change('a.txt', 'M', 'M'), change('b.txt', '.', 'M')])
  await page.getByRole('button', { name: 'Stage hunk' }).click()
  await expect(page.getByText('Staged · going in · 1')).toBeVisible()
  await expect(page.getByText('Unstaged · not yet · 2')).toBeVisible()
  expect((await calls(page, 'WorkingTree')).length).toBeGreaterThan(reads)
  await expect(shown(page)).toHaveText('a.txt')
  await expect(sideShown(page)).toHaveText('Unstaged')
})
