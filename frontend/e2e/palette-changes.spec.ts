import { expect, test, type Page } from '@playwright/test'
import { calls, open, type Scenario } from './support'

// #1235: the changes panel's buttons as commands in the palette, each listed when it applies.

const file = (path: string, index: string, workTree: string, more: object = {}) => ({ path, index, workTree, untracked: false, conflicted: false, submodule: false, added: 1, deleted: 0, ...more })
const stash = (n: number, commit: string) => ({ name: `stash@{${n}}`, short: `stash@{${n}}`, kind: 'stash', commit, subject: 'WIP on main: half done', head: false, upstream: '', ahead: 0, behind: 0, gone: false })

/**
 * A repository with a file staged, one changed, one new, a submodule with nothing to stage of
 * its own, a stash, and a commit to amend; or what's given instead.
 */
function repo(over: { files?: unknown[]; oid?: string; refs?: unknown[] } = {}, more: Scenario = {}): Scenario {
  const files = over.files ?? [file('a.txt', 'M', '.'), file('b.txt', '.', 'M'), file('new.txt', '?', '?', { untracked: true }), file('lib/sub', '.', 'M', { submodule: true, submoduleChanges: true })]
  return {
    graphRows: 0,
    palette: true,
    ...more,
    responses: {
      Refs: over.refs ?? [stash(0, 'f00d')],
      CommitSignatures: [],
      WorkingTree: { status: { files, oid: over.oid ?? 'abc1234' }, signing: { enabled: false }, identity: { name: 'A', email: 'a@b' } },
      LastCommitMessage: 'Tide tables\n\nIn metres.',
      CommitChanges: 'c0ffee',
      StashSave: 'beef',
    },
  }
}

const TITLES = ['Stage all changes', 'Unstage all changes', 'Discard all unstaged changes…', 'Stash changes…', 'Pop the latest stash', 'Apply the latest stash', 'Amend the last commit', 'Commit']
const IDS = ['changes.stageAll', 'changes.unstageAll', 'changes.discardAll', 'changes.stash', 'changes.popStash', 'changes.applyStash', 'changes.amend', 'changes.commit']

type Hooks = {
  __palette: () => void
  __runCommand: (id: string) => void
  __commands: () => { id: string; hidden: boolean; shortcut: string }[]
  __rebind: (id: string, keys: string | null) => Promise<void>
  __respond: (responses: Record<string, unknown>) => void
}

const panel = (page: Page) => page.getByRole('region', { name: 'Uncommitted changes' })
const summary = (page: Page) => page.getByRole('textbox', { name: 'Commit summary' })

async function openPalette(page: Page) {
  await page.evaluate(() => (window as unknown as Hooks).__palette())
  const palette = page.getByRole('dialog', { name: 'Command palette' })
  await expect(palette).toBeVisible()
  return palette
}

/** The Changes commands the palette lists, with nothing typed. */
async function listed(page: Page): Promise<string[]> {
  const palette = await openPalette(page)
  const titles = await palette.getByRole('option').locator('.title').allInnerTexts()
  await palette.getByRole('combobox').press('Escape')
  await expect(palette).toHaveCount(0)
  return titles.filter((t) => TITLES.includes(t))
}

/** Picks a command in the palette by its title. */
async function pick(page: Page, title: string) {
  const palette = await openPalette(page)
  await palette
    .getByRole('option')
    .filter({ has: page.locator('.title').getByText(title, { exact: true }) })
    .click()
  await expect(palette).toHaveCount(0)
}

test('the palette lists each of the changes commands while it would do something', async ({ page }) => {
  await open(page, 'repoView', repo())
  await expect(panel(page)).toBeVisible()
  await expect.poll(() => listed(page)).toEqual(TITLES)
})

test('it leaves them out when they’d do nothing, but each is there to be given a key', async ({ page }) => {
  await open(page, 'repoView', repo({ files: [], oid: '', refs: [] }))
  await expect(page.locator('button.wip')).toContainText(/clean/i)
  expect(await listed(page)).toEqual([])
  const ours = (await page.evaluate(() => (window as unknown as Hooks).__commands())).filter((c) => c.id.startsWith('changes.'))
  expect(ours.map((c) => c.id)).toEqual(IDS)
  expect(ours.every((c) => c.hidden)).toBe(true)
  expect(ours.filter((c) => c.shortcut).map((c) => `${c.id} ${c.shortcut}`)).toEqual(['changes.commit Mod+Enter'])
})

test('Stage all and Unstage all do what their buttons do', async ({ page }) => {
  await open(page, 'repoView', repo())
  const stageAll = panel(page).getByRole('button', { name: 'Stage all', exact: true })
  await stageAll.click()
  await expect(stageAll).toBeEnabled()
  const byButton = await calls(page, 'StageFiles')
  // The submodule has nothing to stage, so the button names the files it does stage.
  expect(byButton).toEqual([['/r', ['b.txt', 'new.txt']]])
  await pick(page, 'Stage all changes')
  await expect.poll(() => calls(page, 'StageFiles')).toEqual([...byButton, ...byButton])

  const unstageAll = panel(page).getByRole('button', { name: 'Unstage all', exact: true })
  await unstageAll.click()
  await expect(unstageAll).toBeEnabled()
  await pick(page, 'Unstage all changes')
  await expect.poll(() => calls(page, 'UnstageFiles')).toEqual([['/r', []], ['/r', []]])
})

test('Discard all… asks first, with the focus on No, and Yes discards what the button would', async ({ page }) => {
  await open(page, 'repoView', repo())
  await expect(panel(page)).toBeVisible()
  await pick(page, 'Discard all unstaged changes…')
  const ask = panel(page).locator('.confirm')
  await expect(ask).toContainText('Discard all unstaged changes?')
  await expect(ask.getByRole('button', { name: 'No' })).toBeFocused()
  expect(await calls(page, 'DiscardFiles')).toEqual([])
  await ask.getByRole('button', { name: 'Yes' }).click()
  await expect.poll(() => calls(page, 'DiscardFiles')).toEqual([['/r', ['b.txt', 'new.txt']]])
})

test('Stash… opens the sheet with the cursor in its message', async ({ page }) => {
  await open(page, 'repoView', repo())
  await expect(panel(page)).toBeVisible()
  await pick(page, 'Stash changes…')
  const sheet = page.getByRole('form', { name: 'Stash files' })
  await expect(sheet.getByRole('heading')).toHaveText('Stash 3 files')
  await expect(sheet.getByRole('textbox')).toBeFocused()
  await page.keyboard.type('half done')
  await page.keyboard.press('Enter')
  await expect.poll(() => calls(page, 'StashSave')).toEqual([['/r', 'half done', true, ['a.txt', 'b.txt', 'new.txt']]])
})

test('Pop and Apply take the newest stash, read again first', async ({ page }) => {
  await open(page, 'repoView', repo())
  await expect(panel(page)).toBeVisible()
  await pick(page, 'Pop the latest stash')
  await expect.poll(() => calls(page, 'StashAction')).toEqual([['/r', 'f00d', 'pop']])
  // A stash made since the list was last read is the newest one now.
  await page.evaluate(([newer, older]) => (window as unknown as Hooks).__respond({ Refs: [newer, older] }), [stash(0, 'beef'), stash(1, 'f00d')])
  await pick(page, 'Apply the latest stash')
  await expect.poll(() => calls(page, 'StashAction')).toEqual([
    ['/r', 'f00d', 'pop'],
    ['/r', 'beef', 'apply'],
  ])
})

test('Amend ticks the box, brings back the last message and puts the cursor in the summary', async ({ page }) => {
  await open(page, 'repoView', repo())
  await expect(panel(page)).toBeVisible()
  await pick(page, 'Amend the last commit')
  await expect(panel(page).getByRole('checkbox', { name: 'Amend' })).toBeChecked()
  await expect(summary(page)).toHaveValue('Tide tables')
  await expect(summary(page)).toBeFocused()
  expect(await listed(page)).not.toContain('Amend the last commit')
})

test('Commit commits as the button does, and with nothing said yet goes to the summary', async ({ page }) => {
  await open(page, 'repoView', repo())
  await expect(panel(page)).toBeVisible()
  await pick(page, 'Commit')
  await expect(summary(page)).toBeFocused()
  expect(await calls(page, 'CommitChanges')).toEqual([])
  await summary(page).fill('Metres throughout')
  await pick(page, 'Commit')
  await expect.poll(() => calls(page, 'CommitChanges')).toEqual([['/r', 'Metres throughout', false]])
})

test('a command brings the changes panel up when something else has the right side', async ({ page }) => {
  await open(page, 'repoView', repo())
  await expect(panel(page)).toBeVisible()
  await page.evaluate(() => (window as unknown as Hooks).__runCommand('view.rightPanel'))
  await expect(panel(page)).toHaveCount(0)
  await pick(page, 'Stage all changes')
  await expect(panel(page)).toBeVisible()
  await expect.poll(() => calls(page, 'StageFiles')).toEqual([['/r', ['b.txt', 'new.txt']]])
})

test('Commit’s keys work outside the commit box, and can be changed', async ({ page }) => {
  await open(page, 'repoView', repo({}, { commandKeys: true }))
  await expect(panel(page)).toBeVisible()
  const hint = panel(page).locator('.commit-row .hint')
  await expect(hint).toHaveText('Ctrl+Enter')
  await summary(page).fill('Metres throughout')
  // From outside the panel, the command answers.
  await summary(page).blur()
  await page.keyboard.press('Control+Enter')
  await expect.poll(() => calls(page, 'CommitChanges')).toEqual([['/r', 'Metres throughout', false]])

  await page.evaluate(() => (window as unknown as Hooks).__rebind('changes.commit', 'Mod+Shift+Enter'))
  await expect(hint).toHaveText('Ctrl+Shift+Enter')
  await summary(page).fill('In metres')
  await panel(page).getByRole('button', { name: 'Description' }).click()
  const description = page.getByRole('textbox', { name: 'Commit description' })
  await description.fill('Every table.')
  await description.press('Control+Enter')
  await page.waitForTimeout(300)
  expect(await calls(page, 'CommitChanges')).toHaveLength(1)
  await description.press('Control+Shift+Enter')
  await expect.poll(() => calls(page, 'CommitChanges')).toEqual([
    ['/r', 'Metres throughout', false],
    ['/r', 'In metres\n\nEvery table.', false],
  ])

  // With no keys at all, the box says none.
  await page.evaluate(() => (window as unknown as Hooks).__rebind('changes.commit', ''))
  await expect(hint).toHaveCount(0)
})
