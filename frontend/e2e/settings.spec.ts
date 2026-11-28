import { expect, test, type Page } from '@playwright/test'
import { calls, open } from './support'

/** Shows one section of the Settings panel, by its name in the list down the left. */
const section = (page: Page, name: string) => page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name, exact: true }).click()

// #808: a repository says which authors are bots, by name or email.
test.describe("a repository's bot authors in settings", () => {
  const prefs = { theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: '/usr/bin/git', cloneDir: '', zoom: 100 }
  const repo = { kinds: [], hide: [], hideKinds: [], showKinds: [], foldableKinds: ['bot', 'docs'], botAuthors: ['Release Bot'], builtInBotAuthor: '*[bot]', cleanupOnPull: false, syncNotes: false }
  const saved = async (page: Parameters<typeof calls>[0]) => ((await calls(page, 'SetRepoPreferences'))[0]?.[1] as { botAuthors: string[] } | undefined)?.botAuthors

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
    await page.getByRole('button', { name: 'Save' }).click()
    await expect.poll(() => saved(page)).toEqual(['Release Bot', '*@bots.example.com', 'Deploy *'])
  })

  test('saves none when the field is emptied', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs, RepoPreferences: repo } })
    await section(page, 'This repository')
    await page.getByRole('textbox', { name: 'Bot authors' }).fill('')
    await page.getByRole('button', { name: 'Save' }).click()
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
    await expect(nav(page).getByRole('button')).toHaveText(['Look', 'Diffs', 'This repository', 'Links', 'Pushing', 'Keyboard', 'Views', 'Git and updates'])
    await expect(nav(page).getByRole('button', { name: 'Look' })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('heading', { name: 'Look', level: 3 })).toBeVisible()
    await expect(page.getByRole('group', { name: 'Theme' })).toBeVisible()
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

  test('still save from any section', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs } })
    await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' }).click()
    await section(page, 'Git and updates')
    await page.getByRole('checkbox', { name: 'Check GitHub for a newer version at startup' }).uncheck()
    await page.getByRole('button', { name: 'Save' }).click()
    const saved = async () => (await calls(page, 'SetPreferences'))[0]?.[0] as { theme: string; updateChecks: boolean } | undefined
    await expect.poll(async () => (await saved())?.theme).toBe('dark')
    await expect.poll(async () => (await saved())?.updateChecks).toBe(false)
  })
})
