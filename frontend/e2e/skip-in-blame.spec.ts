import { expect, test, type Page } from '@playwright/test'
import { calls, open, type Scenario } from './support'

// #1418: a commit goes on the list blame looks past, and comes off it, from its menu in the
// graph. The backend is stubbed; these check what's offered and what's asked of it.

const id = (c: string | number) => String(c).repeat(40)
const file = '.git-blame-ignore-revs'
const rows = Array.from({ length: 4 }, (_, i) => ({ index: i, col: 0, color: 0, up: i ? [{ from: 0, to: 0, color: 0 }] : [], down: [{ from: 0, to: 0, color: 0 }], width: 1, id: id(i), parents: 1, author: `Author ${i}`, authorTime: 1793500000 - i * 60, subject: `Commit ${i}` }))
const view = (place: object): Scenario => ({
  current: 'main',
  toasts: true,
  graphData: rows,
  responses: {
    Refs: [],
    CommitSignatures: [],
    CommitNotes: [],
    WorkingTree: { status: { files: [], oid: id(0) }, identity: { name: 'A', email: 'a@example.com' }, signing: { enabled: false } },
    BlameSkipPlace: { listed: false, file, why: '', ...place },
    SetBlameSkip: { listed: true, file, why: '' },
  },
})
async function rightClick(page: Page, i: number) {
  const box = (await page.locator('.scroller').boundingBox())!
  await page.mouse.click(box.x + 500, box.y + 52 + i * 52 + 26, { button: 'right' })
}

test('skips a commit, says where, and Undo takes it off', async ({ page }) => {
  await open(page, 'repoView', view({}))
  await rightClick(page, 2)
  const item = page.getByRole('menuitem', { name: 'Skip this commit in blame' })
  await expect(item).toContainText(`Adds it to ${file}`)
  expect((await calls(page, 'BlameSkipPlace')).at(-1)).toEqual(['/r', id(2)])
  await item.click()
  await expect(page.getByText(`Blame now skips 2222222. The change to ${file} is yours to commit.`)).toBeVisible()
  await page.getByText('Undo', { exact: true }).click()
  await expect(page.getByText('Blame no longer skips 2222222.')).toBeVisible()
  expect(await calls(page, 'SetBlameSkip')).toEqual([
    ['/r', id(2), true],
    ['/r', id(2), false],
  ])
})

test('a listed commit can come off, and a list that can’t be changed says why', async ({ page }) => {
  await open(page, 'repoView', view({ listed: true }))
  await rightClick(page, 1)
  await page.getByRole('menuitem', { name: 'Stop skipping this commit in blame' }).click()
  await expect.poll(() => calls(page, 'SetBlameSkip')).toEqual([['/r', id(1), false]])

  await open(page, 'repoView', view({ why: 'link' }))
  await rightClick(page, 1)
  const off = page.getByRole('menuitem', { name: 'Skip this commit in blame' })
  await expect(off).toHaveAttribute('aria-disabled', 'true')
  await expect(off).toContainText('is a link')
})
