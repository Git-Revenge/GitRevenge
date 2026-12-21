import { expect, test, type Page } from '@playwright/test'
import { open } from './support'

// The commit panel says which AI tools a commit says helped, in a Help row on its Details tab,
// and washes the trailer each was read from in plum (#1367).

/** A timeline row's height: in the repository view the first commit starts this far down. */
const ROW = 52

const person = { name: 'Ana Cruz', email: 'ana@example.com', time: 1793500000 }
const CAVEAT = 'This is what the commit says. It can’t show how much the tool did, and commits that don’t say may have had help too.'
const claudeLine = 'Claude Opus 5.5 <noreply@anthropic.com>'
const claude = { tool: 'Claude', maker: 'Anthropic', name: 'Claude Opus 5.5', kind: 'trailer', key: 'Co-authored-by', value: claudeLine }
const codex = { tool: 'Codex', maker: 'OpenAI', name: 'Codex', kind: 'trailer', key: 'Assisted-by', value: 'Codex' }
const copilot = { tool: 'Copilot', maker: 'GitHub', name: 'Copilot', kind: 'author', key: 'Author', value: 'Copilot <1+Copilot@users.noreply.github.com>' }
const aider = { tool: 'Aider', maker: 'Aider', name: 'Aider', kind: 'name', key: 'Author', value: 'Kit Mendes (aider) <kit@example.com>' }

async function openCommit(page: Page, help: object[] | null, trailers: { key: string; value: string }[] = []) {
  const commit = { id: '0'.repeat(40), subject: 'Commit 0', body: '', trailers, parents: ['a'.repeat(40)], author: person, committer: person }
  const identity = { name: 'A', email: 'a@example.com' }
  const responses = { Refs: [], CommitSignatures: [], CommitNotes: [], DescribeCommit: { name: '', after: '', since: 0, firstIn: '', contains: '' }, WorkingTree: { status: { files: [] }, identity, signing: { enabled: false } }, CommitDetail: { commit, files: [], help }, CommitRow: 1 }
  await open(page, 'repoView', { graphRows: 3, responses })
  const box = (await page.locator('.scroller').boundingBox())!
  await page.mouse.click(box.x + 500, box.y + ROW + 26)
  await expect(page.getByRole('heading', { name: 'Commit 0' })).toBeVisible()
}
const details = (page: Page) => page.getByRole('tabpanel')
/** The Help row's value. */
const helpRow = (page: Page) => details(page).locator('dt', { hasText: /^Help$/ }).locator('xpath=following-sibling::dd[1]')

test('a co-author trailer: the tool, its maker, where it was read, and the caveat', async ({ page }) => {
  await openCommit(page, [claude], [{ key: 'Co-authored-by', value: claudeLine }])
  await page.getByRole('tab', { name: 'Details' }).click()
  const row = helpRow(page)
  await expect(row).toContainText('Claude Opus 5.5')
  await expect(row).toContainText('by Anthropic')
  await expect(row).toContainText('Named in a Co-authored-by trailer')
  await expect(row).toContainText(CAVEAT)

  // The trailer stays in the trailers, washed in plum.
  await page.getByRole('tab', { name: 'Trailers' }).click()
  const washed = details(page).locator('.trailer.helped')
  await expect(washed).toHaveCount(1)
  await expect(washed).toContainText('Claude Opus 5.5')
  const ground = await washed.evaluate((e) => getComputedStyle(e).backgroundColor)
  expect(ground).not.toBe('rgba(0, 0, 0, 0)')
})

test('several tools are a line each, and only their own trailers are washed', async ({ page }) => {
  await openCommit(page, [claude, codex], [
    { key: 'Co-authored-by', value: 'Mo Okafor <mo@example.com>' },
    { key: 'Co-authored-by', value: claudeLine },
    { key: 'Assisted-by', value: 'Codex' },
  ])
  await page.getByRole('tab', { name: 'Details' }).click()
  await expect(helpRow(page).locator('.help-line')).toHaveCount(2)
  await expect(helpRow(page)).toContainText('Named in an Assisted-by trailer')
  await page.getByRole('tab', { name: 'Trailers' }).click()
  await expect(details(page).locator('.trailer.helped')).toHaveCount(2)
  await expect(details(page).locator('.trailer', { hasText: 'Mo Okafor' })).not.toHaveClass(/helped/)
})

test('an agent as the author, and a mark on a name', async ({ page }) => {
  await openCommit(page, [copilot, aider])
  await page.getByRole('tab', { name: 'Details' }).click()
  await expect(helpRow(page)).toContainText('The author is the tool')
  await expect(helpRow(page)).toContainText('The author’s name ends in (aider)')
})

test('no Help row when the commit says nothing', async ({ page }) => {
  await openCommit(page, null)
  await page.getByRole('tab', { name: 'Details' }).click()
  await expect(details(page).locator('dt', { hasText: 'Signature' })).toBeVisible()
  await expect(details(page).locator('dt', { hasText: /^Help$/ })).toHaveCount(0)
})
