import { expect, test, type Page } from '@playwright/test'
import { calls, events, open } from './support'

/** Shows one section of the Settings panel, by its name in the list down the left. */
const section = (page: Page, name: string) => page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name, exact: true }).click()

// #808: a repository says which authors are bots, by name or email.
test.describe("a repository's bot authors in settings", () => {
  const prefs = { theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: '/usr/bin/git', cloneDir: '', zoom: 100 }
  const repo = { kinds: [], hide: [], hideKinds: [], showKinds: [], foldableKinds: ['bot', 'docs'], botAuthors: ['Release Bot'], builtInBotAuthor: '*[bot]', cleanupOnPull: false, syncNotes: false }
  const saved = async (page: Parameters<typeof calls>[0]) => ((await calls(page, 'SetRepoPreference')).find((c) => c[2] === 'botAuthors')?.[1] as { botAuthors: string[] } | undefined)?.botAuthors

  test('shows the patterns in use and says which one is built in', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs, RepoPreferences: repo } })
    await section(page, 'This repository')
    const field = page.getByRole('textbox', { name: 'Bot authors' })
    await expect(field).toHaveValue('Release Bot')
    await expect(field).toHaveAccessibleDescription(/A name ending in \[bot\] is always a bot/)
  })

  test('saves patterns parted by commas, keeping the spaces inside a name', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs, RepoPreferences: repo } })
    await section(page, 'This repository')
    await page.getByRole('textbox', { name: 'Bot authors' }).fill(' Release Bot ,*@bots.example.com,, Deploy * ')
    await page.getByRole('textbox', { name: 'Bot authors' }).press('Enter')
    await expect.poll(() => saved(page)).toEqual(['Release Bot', '*@bots.example.com', 'Deploy *'])
  })

  test('saves none when the field is emptied', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs, RepoPreferences: repo } })
    await section(page, 'This repository')
    await page.getByRole('textbox', { name: 'Bot authors' }).fill('')
    await page.getByRole('textbox', { name: 'Bot authors' }).blur()
    await expect.poll(() => saved(page)).toEqual([])
  })
})

// #1095: the panel's sections, most used first, each saying where its settings are kept.
test.describe('the settings sections', () => {
  const prefs = { theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: '/usr/bin/git', cloneDir: '', zoom: 100 }
  const repo = { kinds: [], hide: [], hideKinds: [], showKinds: [], foldableKinds: [], botAuthors: [], builtInBotAuthor: '*[bot]', cleanupOnPull: false, syncNotes: false }
  const nav = (page: Page) => page.getByRole('navigation', { name: 'Settings sections' })

  test('are listed most used first, and open at Look', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs } })
    await expect(nav(page).getByRole('button')).toHaveText(['Look', 'Diffs', 'This repository', 'Links', 'Pushing', 'Keyboard', 'Views', 'Other apps', 'Git and updates'])
    await expect(nav(page).getByRole('button', { name: 'Look' })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('heading', { name: 'Look', level: 3 })).toBeVisible()
    await expect(page.getByRole('group', { name: 'Light or dark' })).toBeVisible()
    await expect(page.getByRole('checkbox', { name: 'Read code to compare it' })).toHaveCount(0)
  })

  test('show one at a time, each saying where its settings are kept', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs, RepoPreferences: repo } })
    await expect(page.getByText('Kept on this computer', { exact: true })).toBeVisible()
    const kept = {
      Diffs: 'Kept on this computer',
      'This repository': 'Kept in tidewater’s git config',
      Links: 'Each link is kept in tidewater’s git config or your global one',
      Pushing: 'Kept in tidewater’s git config or your global one, as you choose',
      Keyboard: 'Kept on this computer',
      Views: 'Kept on this computer · experimental',
      'Other apps': 'Kept on this computer',
      'Git and updates': 'Kept on this computer',
    }
    for (const [name, line] of Object.entries(kept)) {
      await section(page, name)
      await expect(nav(page).getByRole('button', { name, exact: true })).toHaveAttribute('aria-current', 'page')
      await expect(page.getByRole('heading', { name, level: 3 })).toBeVisible()
      await expect(page.getByText(line, { exact: true })).toBeVisible()
    }
  })

  test('put each setting in its new place', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs, RepoPreferences: repo } })
    await section(page, 'Diffs')
    await expect(page.getByRole('checkbox', { name: 'Read code to compare it' })).toBeVisible()
    await expect(page.getByRole('combobox', { name: 'Line diff' })).toBeVisible()
    await section(page, 'This repository')
    await expect(page.getByRole('button', { name: 'Trailer care…' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Hidden branches' })).toBeVisible()
    await section(page, 'Git and updates')
    await expect(page.getByRole('textbox', { name: 'Git executable' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Clone into' })).toBeVisible()
    await expect(page.getByRole('checkbox', { name: 'Check GitHub for a newer version at startup' })).toBeChecked()
    await expect(page.getByRole('button', { name: 'Edit git config…' })).toBeVisible()
  })

  test('say when no repository is open', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs } })
    await section(page, 'This repository')
    await expect(page.getByText('No repository is open.', { exact: false })).toBeVisible()
    await expect(page.getByText('Kept in the open repository’s git config', { exact: true })).toBeVisible()
    await section(page, 'Pushing')
    await expect(page.getByText('Kept in your global git config', { exact: true })).toBeVisible()
  })
})

// #1096: each change takes effect at once and is saved, one setting at a time, with Undo.
test.describe('settings saved as you go', () => {
  const prefs = { theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: '/usr/bin/git', cloneDir: '', zoom: 100 }
  const repo = { kinds: [], hide: ['wip/*'], hideKinds: ['bot'], showKinds: [], foldableKinds: [], botAuthors: [], builtInBotAuthor: '*[bot]', cleanupOnPull: false, syncNotes: false }
  const saves = (page: Page) => calls(page, 'SetPreference')
  const repoSaves = (page: Page) => calls(page, 'SetRepoPreference')

  test('has no Save button, and a change saves that one setting at once', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs } })
    await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0)
    await expect(page.getByRole('status').filter({ hasText: 'Changes are saved as you make them.' })).toBeVisible()
    await page.getByRole('group', { name: 'Light or dark' }).getByRole('button', { name: 'Dark' }).click()
    await expect.poll(async () => (await saves(page)).map((c) => [c[1], (c[0] as { theme: string }).theme])).toEqual([['theme', 'dark']])
    await expect(page.getByRole('status').filter({ hasText: 'Light or dark: saved.' })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-theme', /dark/)
  })

  test('Undo puts back the setting changed last', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs } })
    await page.getByRole('group', { name: 'Light or dark' }).getByRole('button', { name: 'Dark' }).click()
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByRole('group', { name: 'Light or dark' }).getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(async () => (await saves(page)).map((c) => (c[0] as { theme: string }).theme)).toEqual(['dark', ''])
    await expect(page.getByRole('status').filter({ hasText: 'Light or dark: put back.' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)
  })

  test('a pattern saves when its box is left, and only its own field', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs, RepoPreferences: repo } })
    await section(page, 'This repository')
    const box = page.getByRole('textbox', { name: 'Hidden branches' })
    await box.fill('wip/*, gh-pages')
    await box.blur()
    await expect.poll(async () => (await repoSaves(page)).map((c) => [c[2], (c[1] as { hide: string[] }).hide])).toEqual([['hide', ['wip/*', 'gh-pages']]])
    await expect(page.getByRole('status').filter({ hasText: 'Hidden branches: saved.' })).toBeVisible()
  })

  test('a pattern also saves a moment after typing stops', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs, RepoPreferences: repo } })
    await section(page, 'This repository')
    await page.getByRole('textbox', { name: 'Bot authors' }).fill('Release Bot')
    await expect.poll(async () => (await repoSaves(page)).map((c) => c[2]), { timeout: 4000 }).toEqual(['botAuthors'])
  })

  test('a change that fails says why beside its row, and the row shows what is saved', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs }, failures: { SetPreference: 'The settings file is read-only.' } })
    await section(page, 'Git and updates')
    const box = page.getByRole('checkbox', { name: 'Check GitHub for a newer version at startup' })
    // A click, not uncheck(): the failed save puts the tick back before uncheck() could see it go.
    await box.click()
    await expect(page.getByRole('alert').filter({ hasText: 'The settings file is read-only.' })).toBeVisible()
    await expect(box).toBeChecked()
    await expect(page.getByRole('status').filter({ hasText: 'Changes are saved as you make them.' })).toBeVisible()
  })

  test('closing saves a box still being typed in', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs } })
    await section(page, 'Git and updates')
    await page.getByRole('textbox', { name: 'Clone into' }).fill('/home/me/src')
    await page.keyboard.press('Escape')
    await expect.poll(async () => (await saves(page)).map((c) => [c[1], (c[0] as { cloneDir: string }).cloneDir])).toEqual([['cloneDir', '/home/me/src']])
  })
})

// #1097: a search above the sections finds settings in any of them.
test.describe('searching the settings', () => {
  const prefs = { theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: '/usr/bin/git', cloneDir: '', zoom: 100 }
  const repo = { kinds: [], hide: [], hideKinds: [], showKinds: [], foldableKinds: [], botAuthors: [], builtInBotAuthor: '*[bot]', cleanupOnPull: false, syncNotes: false }
  const box = (page: Page) => page.getByRole('searchbox', { name: 'Search settings' })
  const nav = (page: Page) => page.getByRole('navigation', { name: 'Settings sections' })

  test('has the focus when the panel opens', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs } })
    await expect(box(page)).toBeFocused()
  })

  test('shows every match from any section, each under its section’s name', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs, RepoPreferences: repo } })
    await box(page).fill('push')
    await expect(page.getByRole('heading', { name: 'Settings matching “push”', level: 3 })).toBeVisible()
    await expect(page.getByRole('heading', { level: 4 })).toHaveText(['This repository', 'Pushing'])
    await expect(page.getByRole('checkbox', { name: 'Sync notes on fetch, pull and push' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Bot authors' })).toHaveCount(0)
    await expect(page.getByRole('group', { name: 'Light or dark' })).toHaveCount(0)
  })

  test('finds a setting by a word it is known by', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs } })
    await box(page).fill('Night')
    await expect(page.getByRole('group', { name: 'Light or dark' })).toBeVisible()
    await expect(page.getByText('1 setting', { exact: true })).toBeVisible()
    await expect(page.getByRole('slider', { name: 'Zoom' })).toHaveCount(0)
  })

  test('counts each section’s matches, and greys the ones with none', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs } })
    await box(page).fill('folder')
    await expect(nav(page).getByRole('button', { name: /^Git and updates/ })).toContainText('1')
    await expect(nav(page).getByRole('button', { name: /^Look/ })).toHaveClass(/empty/)
    await expect(nav(page).getByRole('button', { name: /^Git and updates/ })).not.toHaveClass(/empty/)
    await nav(page).getByRole('button', { name: /^Look/ }).click()
    await expect(box(page)).toHaveValue('')
    await expect(page.getByRole('heading', { name: 'Look', level: 3 })).toBeVisible()
  })

  test('says when nothing is found', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs } })
    await box(page).fill('quantum')
    await expect(page.getByText('No setting matches that.', { exact: false })).toBeVisible()
    await expect(page.getByText('0 settings', { exact: true })).toBeVisible()
  })

  test('Escape clears the search, and a second Escape closes the panel', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs } })
    await box(page).fill('zoom')
    await box(page).press('Escape')
    await expect(box(page)).toHaveValue('')
    await expect(page.getByRole('heading', { name: 'Look', level: 3 })).toBeVisible()
    expect(await events(page, 'close')).toHaveLength(0)
    await box(page).press('Escape')
    await expect.poll(async () => (await events(page, 'close')).length).toBe(1)
  })
})

// #1098: long parts fold, and a setting that also changes in place says where.
test.describe('folded parts of settings, and where else a setting lives', () => {
  const prefs = { theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: '/usr/bin/git', cloneDir: '', zoom: 100, diffCode: true, languages: ['Go', 'Rust', 'TypeScript'] }
  const kinds = [
    { kind: 'trunk', patterns: ['main'], defaults: ['main'] },
    { kind: 'feature', patterns: ['feat/*'], defaults: ['feature/*'] },
    { kind: 'bug', patterns: ['fix/*'], defaults: ['bug/*'] },
  ]
  const repo = { kinds, hide: [], hideKinds: [], showKinds: [], foldableKinds: [], botAuthors: [], builtInBotAuthor: '*[bot]', cleanupOnPull: false, syncNotes: false }

  test('branch kinds fold to one row naming the changed ones, and open in place', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs, RepoPreferences: repo } })
    await section(page, 'This repository')
    await expect(page.getByText('3 kinds, Feature and Bug changed', { exact: true })).toBeVisible()
    const toggle = page.getByRole('button', { name: 'Change… Branch kinds' })
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(page.getByRole('textbox', { name: 'Trunk', exact: true })).toHaveCount(0)
    await toggle.click()
    await expect(page.getByRole('button', { name: 'Done Branch kinds' })).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByRole('textbox', { name: 'Trunk', exact: true })).toHaveValue('main')
    await expect(page.getByRole('textbox', { name: 'Feature', exact: true })).toHaveValue('feat/*')
    await page.getByRole('button', { name: 'Use defaults for Feature' }).click()
    await expect(page.getByRole('textbox', { name: 'Feature', exact: true })).toHaveValue('feature/*')
    await expect(page.getByText('3 kinds, Bug changed', { exact: true })).toBeVisible()
  })

  test('says none changed when every kind is as it comes', async ({ page }) => {
    const plain = { ...repo, kinds: kinds.map((k) => ({ ...k, patterns: k.defaults })) }
    await open(page, 'settings', { responses: { Preferences: prefs, RepoPreferences: plain } })
    await section(page, 'This repository')
    await expect(page.getByText('3 kinds, none changed', { exact: true })).toBeVisible()
  })

  test('the languages read as code fold to a count that opens to the list', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs } })
    await section(page, 'Diffs')
    const count = page.getByRole('button', { name: '3 languages' })
    await expect(count).toHaveAttribute('aria-expanded', 'false')
    await expect(page.getByRole('list', { name: 'Languages read as code' })).toHaveCount(0)
    await count.click()
    await expect(page.getByRole('list', { name: 'Languages read as code' }).getByRole('listitem')).toHaveText(['Go', 'Rust', 'TypeScript'])
  })

  test('a setting that also changes in place says where', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs, RepoPreferences: repo } })
    await expect(page.getByText('also in the graph’s view menu', { exact: true })).toBeVisible()
    await section(page, 'Diffs')
    await expect(page.getByText('also in each diff', { exact: true })).toHaveCount(2)
    await expect(page.getByRole('checkbox', { name: 'Read code to compare it' })).toBeVisible()
    await section(page, 'This repository')
    await expect(page.getByText('also in each branch’s menu', { exact: true })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Hidden branches' })).toBeVisible()
  })
})

// #1108: a box you type in that fails to save keeps what was typed and asks for a fix.
test.describe('a box that fails to save', () => {
  const prefs = { theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: '/usr/bin/git', cloneDir: '/home/me/code', zoom: 100 }
  const repo = { kinds: [], hide: ['wip/*'], hideKinds: [], showKinds: [], foldableKinds: [], botAuthors: [], builtInBotAuthor: '*[bot]', cleanupOnPull: false, syncNotes: false }
  const notThere = 'No folder at /nowhere.'
  const fails = { Preferences: prefs, RepoPreferences: repo }

  test('keeps what was typed, says why, and has the focus back to fix it', async ({ page }) => {
    await open(page, 'settings', { responses: fails, failures: { SetPreference: notThere } })
    await section(page, 'Git and updates')
    const box = page.getByRole('textbox', { name: 'Clone into' })
    await box.fill('/nowhere')
    await box.press('Tab')
    await expect(page.getByRole('alert').filter({ hasText: notThere })).toBeVisible()
    await expect(box).toHaveValue('/nowhere')
    await expect(box).toHaveAttribute('aria-invalid', 'true')
    await expect(box).toBeFocused()
  })

  test('is tried once: leaving it again with the same text sends nothing more', async ({ page }) => {
    await open(page, 'settings', { responses: fails, failures: { SetPreference: notThere } })
    await section(page, 'Git and updates')
    const box = page.getByRole('textbox', { name: 'Clone into' })
    await box.fill('/nowhere')
    await box.press('Enter')
    await expect(page.getByRole('alert').filter({ hasText: notThere })).toBeVisible()
    await box.press('Enter')
    await box.blur()
    expect((await calls(page, 'SetPreference')).length).toBe(1)
  })

  test('typed back to what is saved, it has nothing wrong', async ({ page }) => {
    await open(page, 'settings', { responses: fails, failures: { SetPreference: notThere } })
    await section(page, 'Git and updates')
    const box = page.getByRole('textbox', { name: 'Clone into' })
    await box.fill('/nowhere')
    await box.press('Enter')
    await expect(page.getByRole('alert').filter({ hasText: notThere })).toBeVisible()
    await box.fill('/home/me/code')
    await box.press('Enter')
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(box).toHaveAttribute('aria-invalid', 'false')
  })

  test('stops a close once to ask for a fix; closing again keeps what is saved', async ({ page }) => {
    await open(page, 'settings', { responses: fails, failures: { SetPreference: notThere } })
    await section(page, 'Git and updates')
    const box = page.getByRole('textbox', { name: 'Clone into' })
    await box.fill('/nowhere')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('status').filter({ hasText: 'Clone into: not saved. Fix it, or close again to keep what’s saved.' })).toBeVisible()
    await expect(box).toBeFocused()
    expect(await events(page, 'close')).toHaveLength(0)
    await page.keyboard.press('Escape')
    await expect.poll(async () => (await events(page, 'close')).length).toBe(1)
    expect((await calls(page, 'SetPreference')).length).toBe(1)
  })

  test('brings its section back to be fixed', async ({ page }) => {
    await open(page, 'settings', { responses: fails, failures: { SetPreference: notThere } })
    await section(page, 'Git and updates')
    await page.getByRole('textbox', { name: 'Git executable' }).fill('/nowhere/git')
    await section(page, 'Look')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('heading', { name: 'Git and updates', level: 3 })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Git executable' })).toBeFocused()
    await expect(page.getByRole('textbox', { name: 'Git executable' })).toHaveValue('/nowhere/git')
  })

  test('keeps a pattern as typed, too', async ({ page }) => {
    await open(page, 'settings', { responses: fails, failures: { SetRepoPreference: 'Git config is locked.' } })
    await section(page, 'This repository')
    const box = page.getByRole('textbox', { name: 'Hidden branches' })
    await box.fill('wip/*, gh-pages')
    await box.press('Tab')
    await expect(page.getByRole('alert').filter({ hasText: 'Git config is locked.' })).toBeVisible()
    await expect(box).toHaveValue('wip/*, gh-pages')
    await expect(box).toBeFocused()
  })

  test('a switch still goes back to what is saved', async ({ page }) => {
    await open(page, 'settings', { responses: fails, failures: { SetRepoPreference: 'Git config is locked.' } })
    await section(page, 'This repository')
    const sw = page.getByRole('checkbox', { name: 'Sync notes on fetch, pull and push' })
    await sw.click()
    await expect(page.getByRole('alert').filter({ hasText: 'Git config is locked.' })).toBeVisible()
    await expect(sw).not.toBeChecked()
    await page.keyboard.press('Escape')
    await expect.poll(async () => (await events(page, 'close')).length).toBe(1)
  })
})
