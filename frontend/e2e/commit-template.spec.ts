import { expect, test, type Page } from '@playwright/test'
import { calls, open } from './support'

// #1237: an empty commit box starts from the person's commit.template, its comment lines are
// notes under the box, and the template's own text can't be committed unchanged.
const me = { name: 'Emily Carter', email: 'emily@tidewater.example' }
const change = (path: string) => ({ path, index: 'M', workTree: '.', untracked: false, conflicted: false })
const template = {
  path: '/home/emily/.gitmessage',
  summary: '[TIDE-] ',
  body: 'Why:\n\nHow:',
  notes: ['Keep the summary under 50 characters.', '', 'Types: feat, fix, docs'],
  problem: '',
}
const panel = (t: object | null = template) => ({
  head: 'main',
  responses: {
    WorkingTree: { status: { oid: 'a'.repeat(40), head: 'main', upstream: '', ahead: 0, behind: 0, files: [change('src/tides.ts')] }, identity: me, signing: { enabled: false } },
    CommitTemplate: t,
    LastCommitMessage: 'Add the tide tables\n\nWith the harbour office times.\n',
    CommitChanges: 'c'.repeat(40),
  },
})

const summaryBox = (page: Page) => page.getByRole('textbox', { name: 'Commit summary' })
const bodyBox = (page: Page) => page.getByRole('textbox', { name: 'Commit description' })
const amendBox = (page: Page) => page.getByRole('checkbox', { name: 'Amend' })
const notes = (page: Page) => page.locator('details.template-notes')

test.describe('the commit template', () => {
  test('starts an empty box, with its notes under it', async ({ page }) => {
    await open(page, 'workingTree', panel())
    await expect(summaryBox(page)).toHaveValue('[TIDE-] ')
    await expect(bodyBox(page)).toHaveValue('Why:\n\nHow:')
    await expect(notes(page).locator('pre')).toBeHidden()
    await notes(page).getByText('Notes from your commit template').click()
    await expect(notes(page).locator('pre')).toHaveText('Keep the summary under 50 characters.\n\nTypes: feat, fix, docs')
  })

  test('isn’t committed unchanged, and starts the next commit too', async ({ page }) => {
    await open(page, 'workingTree', panel())
    await expect(summaryBox(page)).toHaveValue('[TIDE-] ')
    await expect(page.getByRole('button', { name: 'Fill in the template to commit 1 file' })).toBeDisabled()
    await expect(page.getByText('1 file going in. Now fill in the template to say what the commit does.')).toBeVisible()
    // Commit's keys take the cursor to the summary, to fill it in.
    await bodyBox(page).press('Control+Enter')
    await expect(summaryBox(page)).toBeFocused()
    expect(await calls(page, 'CommitChanges')).toEqual([])
    // Spacing alone doesn't change it.
    await summaryBox(page).fill('[TIDE-]')
    await expect(page.getByRole('button', { name: 'Fill in the template to commit 1 file' })).toBeDisabled()
    await summaryBox(page).fill('[TIDE-12] Fix the tide tables')
    await page.getByRole('button', { name: 'Commit 1 file to main' }).click()
    await expect.poll(() => calls(page, 'CommitChanges')).toEqual([['/r', '[TIDE-12] Fix the tide tables\n\nWhy:\n\nHow:', false]])
    await expect(summaryBox(page)).toHaveValue('[TIDE-] ')
    await expect(bodyBox(page)).toHaveValue('Why:\n\nHow:')
  })

  test('gives way to Amend, and comes back when it’s unticked', async ({ page }) => {
    await open(page, 'workingTree', panel())
    await expect(summaryBox(page)).toHaveValue('[TIDE-] ')
    await amendBox(page).check()
    await expect(summaryBox(page)).toHaveValue('Add the tide tables')
    await expect(bodyBox(page)).toHaveValue('With the harbour office times.')
    // Amending starts from the last commit's message, not the template: its notes go too.
    await expect(notes(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Amend commit', exact: true })).toBeEnabled()
    await amendBox(page).uncheck()
    await expect(summaryBox(page)).toHaveValue('[TIDE-] ')
    await expect(notes(page)).toBeVisible()
  })

  // An undone commit's message comes back over the template, which said nothing yet.
  test('gives way to an undone commit’s message', async ({ page }) => {
    const made = 'c'.repeat(40)
    const label = 'Commit “[TIDE-12] Fix the tide tables”'
    const setup = panel()
    await open(page, 'workingTree', { ...setup, responses: { ...setup.responses, UndoState: { undo: label, redo: '', undoCommit: made, redoCommit: '' } } })
    await summaryBox(page).fill('[TIDE-12] Fix the tide tables')
    await page.getByRole('button', { name: 'Commit 1 file to main' }).click()
    await expect(page.getByRole('status')).toContainText('Committed ccccccc')
    await expect(summaryBox(page)).toHaveValue('[TIDE-] ')
    await page.evaluate(
      ([l, c]) => {
        const w = window as unknown as { __respond: (r: object) => void; __emit: (n: string, d: object) => void }
        w.__respond({ UndoState: { undo: '', redo: l, undoCommit: '', redoCommit: c } })
        w.__emit('undo:changed', { path: '/r' })
      },
      [label, made] as const,
    )
    await expect(summaryBox(page)).toHaveValue('[TIDE-12] Fix the tide tables')
    await expect(bodyBox(page)).toHaveValue('Why:\n\nHow:')
  })

  test('says why one isn’t used', async ({ page }) => {
    await open(page, 'workingTree', panel({ path: '/home/emily/.gitmessage', summary: '', body: '', notes: null, problem: "It's a link, which can lead anywhere. Name the file itself in commit.template." }))
    const said = page.getByRole('note').filter({ hasText: "isn't used" })
    await expect(said).toContainText("Your commit template, /home/emily/.gitmessage, isn't used. It's a link, which can lead anywhere.")
    await expect(summaryBox(page)).toHaveValue('')
    await expect(said.getByRole('button', { name: 'Git Config' })).toBeVisible()
    // Once a message is begun, the box says no more about it.
    await summaryBox(page).fill('Fix the tide tables')
    await expect(said).toHaveCount(0)
  })

  test('leaves the box empty without one', async ({ page }) => {
    await open(page, 'workingTree', panel(null))
    await expect(page.getByRole('button', { name: 'Describe it to commit 1 file' })).toBeDisabled()
    await expect(summaryBox(page)).toHaveValue('')
    await expect(notes(page)).toHaveCount(0)
    expect(await calls(page, 'CommitTemplate')).toEqual([['/r']])
  })
})
