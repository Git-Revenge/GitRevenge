import { expect, test, type Page } from '@playwright/test'
import { calls, open } from './support'

// #1370: the help marks can be hidden, this repository's rules for telling a tool are listed and
// written in Settings, and the first mark a repository shows comes with a note on what it means.

const section = (page: Page, name: string) => page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name, exact: true }).click()
const prefs = { theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: '/usr/bin/git', cloneDir: '', zoom: 100, helpMarks: true }
const repo = { kinds: [], hide: [], hideKinds: [], showKinds: [], foldableKinds: [], botAuthors: [], builtInBotAuthor: '*[bot]', cleanupOnPull: false, syncNotes: false }

const rule = (tool: string, over: Record<string, unknown> = {}) => ({ tool, maker: '', emails: [], names: [], keys: [], suffixes: [], off: false, scope: 'builtin', changed: '', builtIn: true, own: null, configKey: `gitrevenge-help.${tool}`, ...over })
const settings = {
  rules: [
    rule('Claude', { maker: 'Anthropic', emails: ['noreply@anthropic.com'], names: ['Claude*'] }),
    rule('Cursor', { maker: 'Anysphere', emails: ['cursoragent@cursor.com'], off: true, changed: 'local', own: { tool: 'Cursor', maker: '', emails: [], names: [], keys: [], suffixes: [], off: true, scope: 'local', changed: '' } }),
    rule('Tabnine', { scope: 'local', builtIn: false, emails: ['*@tabnine.com'], own: { tool: 'Tabnine', maker: '', emails: ['*@tabnine.com'], names: [], keys: [], suffixes: [], off: false, scope: 'local', changed: '' } }),
  ],
  keys: [
    { key: 'Assisted-by', off: false, configKey: 'gitrevenge-help.Assisted-by' },
    { key: 'Generated-by', off: false, configKey: 'gitrevenge-help.Generated-by' },
  ],
}

test.describe('help marks in settings', () => {
  test('a switch in Look hides the marks, and is on to begin with', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs } })
    const box = page.getByRole('checkbox', { name: 'Mark commits that say a tool helped' })
    await expect(box).toBeChecked()
    await expect(box).toHaveAccessibleDescription(/Commits without it may have had help too; they just don’t say\./)
    await box.uncheck()
    await expect.poll(async () => (await calls(page, 'SetPreference')).map((c) => [c[1], (c[0] as { helpMarks: boolean }).helpMarks])).toEqual([['helpMarks', false]])
  })

  test('is found by searching for the tools', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs, RepoPreferences: repo } })
    await page.getByRole('searchbox').fill('copilot')
    await expect(page.getByRole('checkbox', { name: 'Mark commits that say a tool helped' })).toBeVisible()
    await expect(page.getByRole('button', { name: /AI tools/ })).toBeVisible()
  })
})

test.describe("a repository's AI tool rules", () => {
  const openRules = async (page: Page) => {
    await open(page, 'settings', { responses: { Preferences: prefs, RepoPreferences: repo, HelpSettings: settings, SetHelpRule: settings, SetHelpRuleOff: settings, RemoveHelpRule: settings } })
    await section(page, 'This repository')
    await page.getByRole('button', { name: /AI tools/ }).click()
    return page.getByRole('list', { name: 'AI tool rules' })
  }

  test('lists every rule with what it matches and its git config key', async ({ page }) => {
    const rules = await openRules(page)
    await expect(rules.getByRole('listitem')).toHaveCount(5)
    const claude = rules.getByRole('listitem').filter({ hasText: 'Claude' })
    await expect(claude).toContainText('Email “noreply@anthropic.com”; Name “Claude*”')
    await expect(claude).toContainText('gitrevenge-help.Claude')
    await expect(claude).toContainText('Built in')
    await expect(rules.getByRole('listitem').filter({ hasText: 'Tabnine' })).toContainText('Added in this repository’s config')
    // Cursor is off in this repository.
    await expect(rules.getByRole('checkbox', { name: 'Mark commits that say Cursor helped' })).not.toBeChecked()
    await expect(rules.getByRole('checkbox', { name: 'Read Assisted-by trailers' })).toBeChecked()
  })

  test('turns a tool off, and a by-value key, in this repository', async ({ page }) => {
    const rules = await openRules(page)
    await rules.getByRole('checkbox', { name: 'Mark commits that say Claude helped' }).uncheck()
    await expect.poll(() => calls(page, 'SetHelpRuleOff')).toEqual([['/r', 'Claude', true]])
    await rules.getByRole('checkbox', { name: 'Read Generated-by trailers' }).uncheck()
    await expect.poll(async () => (await calls(page, 'SetHelpRuleOff')).at(-1)).toEqual(['/r', 'Generated-by', true])
  })

  test('adds a rule, with patterns parted by commas', async ({ page }) => {
    await openRules(page)
    await page.getByRole('button', { name: 'Add a rule for this repository' }).click()
    const form = page.getByRole('form', { name: 'A rule for this repository' })
    await form.getByRole('textbox', { name: 'Tool' }).fill('Windsurf')
    await form.getByRole('textbox', { name: 'Made by' }).fill('Codeium')
    await form.getByRole('textbox', { name: 'Name', exact: true }).fill(' Windsurf * , Cascade')
    await form.getByRole('textbox', { name: 'Trailer key' }).fill('Windsurf-Session')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect.poll(async () => (await calls(page, 'SetHelpRule')).at(-1)).toEqual(['/r', { tool: 'Windsurf', maker: 'Codeium', emails: [], names: ['Windsurf *', 'Cascade'], keys: ['Windsurf-Session'], suffixes: [], off: false, scope: '', changed: '' }])
    await expect(form).toHaveCount(0)
  })

  test('adds to a built-in rule, and removes a rule of its own', async ({ page }) => {
    const rules = await openRules(page)
    await rules.getByRole('button', { name: 'Add to the Claude rule' }).click()
    const form = page.getByRole('form', { name: 'Add to the Claude rule' })
    await expect(form.getByRole('textbox', { name: 'Tool' })).toBeDisabled()
    await form.getByRole('textbox', { name: 'Trailer key' }).fill('Claude-Session')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect.poll(async () => ((await calls(page, 'SetHelpRule')).at(-1)?.[1] as { tool: string; keys: string[] } | undefined)?.keys).toEqual(['Claude-Session'])
    await rules.getByRole('button', { name: 'Remove the Tabnine rule' }).click()
    await expect.poll(() => calls(page, 'RemoveHelpRule')).toEqual([['/r', 'Tabnine']])
  })

  test('says why a rule wasn’t written', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs, RepoPreferences: repo, HelpSettings: settings }, failures: { SetHelpRule: 'A rule needs an address, a name, a key or a mark on a name to match.' } })
    await section(page, 'This repository')
    await page.getByRole('button', { name: /AI tools/ }).click()
    await page.getByRole('button', { name: 'Add a rule for this repository' }).click()
    await page.getByRole('textbox', { name: 'Tool' }).fill('Nothing')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('alert')).toContainText('A rule needs an address, a name, a key or a mark on a name to match.')
    // The form stays, to put it right.
    await expect(page.getByRole('form', { name: 'A rule for this repository' })).toBeVisible()
  })
})

test.describe("the help mark's note", () => {
  const id = (i: number) => String(i).padStart(40, '0')
  const claude = { tool: 'Claude', maker: 'Anthropic', name: 'Claude Opus 5.5', kind: 'trailer', key: 'Co-authored-by', value: 'Claude Opus 5.5 <noreply@anthropic.com>' }
  const scenario = { graphRows: 5, graphHelp: { [id(1)]: [claude] }, responses: { Refs: [], CommitSignatures: [], Preferences: prefs } }
  const note = (page: Page) => page.getByRole('note', { name: 'What the help mark means' })

  test('says once what the mark means, and that commits without it may have had help too', async ({ page }) => {
    await open(page, 'graph', scenario)
    await expect(note(page)).toHaveText(/This mark means the commit says a tool helped write it\. Commits without it may have had help too; they just don’t say\./)
    await expect(note(page)).not.toContainText(/human/i)
    await note(page).getByRole('button', { name: 'Got it' }).click()
    await expect(note(page)).toHaveCount(0)
    // Answered, it isn't shown for this repository again.
    await page.reload()
    await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true)
    await expect(page.locator('.scroller')).toHaveAttribute('aria-rowcount', '5')
    await expect(note(page)).toHaveCount(0)
  })

  test('can hide the marks straight away', async ({ page }) => {
    await open(page, 'graph', scenario)
    await note(page).getByRole('button', { name: 'Hide these marks' }).click()
    await expect.poll(async () => (await calls(page, 'SetPreference')).map((c) => [c[1], (c[0] as { helpMarks: boolean }).helpMarks])).toEqual([['helpMarks', false]])
    await expect(note(page)).toHaveCount(0)
    // Without the mark, the row's actions don't speak of it either.
    const box = (await page.locator('.scroller').boundingBox())!
    await page.mouse.move(box.x + 200, box.y + 26 + 52 + 15)
    await expect(page.getByRole('group', { name: 'Actions for 0000000', exact: true })).toBeVisible()
  })

  test("isn't shown in a repository whose commits don't say", async ({ page }) => {
    await open(page, 'graph', { ...scenario, graphHelp: {} })
    await expect(page.locator('.scroller')).toHaveAttribute('aria-rowcount', '5')
    await expect(note(page)).toHaveCount(0)
  })
})
