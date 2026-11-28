import { expect, test, type Page } from '@playwright/test'
import { open } from './support'

// #1099: Trailer care and the shortcuts open over Settings, which is still there, at the same
// section, when they close. Git Config is a tab, so opening it takes Settings away.

const restored = {
  tabs: [{ path: '/r', name: 'tidewater', head: 'main' }],
  active: '/r',
  failed: [],
  configTabId: 'gitrevenge:gitconfig',
  configTab: '',
  insightsTabId: 'gitrevenge:insights',
  insightsTab: '',
  ignoreTabId: 'gitrevenge:ignore',
  ignoreTab: '',
  peopleTabId: 'gitrevenge:people',
  peopleTab: '',
}
const shell = {
  graphRows: 4,
  responses: {
    Environment: { gitVersion: '2.50.0', gitPath: 'git', lfsVersion: '', minVersion: '2.30.0', problem: '' },
    Version: '1.2.3',
    RestoreSession: restored,
    Refs: [],
    CommitSignatures: [],
    Preferences: { theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: '/usr/bin/git', cloneDir: '', zoom: 100 },
    RepoPreferences: { kinds: [], hide: [], hideKinds: [], showKinds: [], foldableKinds: [], botAuthors: [], builtInBotAuthor: '*[bot]', cleanupOnPull: false, syncNotes: false },
    TrailerCare: { questions: [], open: 0, people: [], peopleOpen: 0, joined: { spellings: [], several: 0, bots: 0 }, keys: [], status: { reading: false, read: 0, total: 0, done: true, commits: 0 } },
  },
}

const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' })
const section = (page: Page, name: string) => settings(page).getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name, exact: true }).click()

async function openSettings(page: Page) {
  await open(page, 'app', shell)
  await expect(page.getByRole('navigation', { name: 'Open repositories' }).getByText('tidewater')).toBeVisible()
  await page.keyboard.press('Control+Comma')
  await expect(settings(page)).toBeVisible()
}

test.describe('tools opened from Settings (#1099)', () => {
  test('Trailer care opens over Settings, and closing it comes back to This repository', async ({ page }) => {
    await openSettings(page)
    await section(page, 'This repository')
    await settings(page).getByRole('button', { name: 'Trailer care…' }).click()
    const care = page.getByRole('dialog', { name: 'Trailer care' })
    await expect(care).toBeVisible()
    await expect(settings(page)).toBeVisible()
    // Over it: the newer panel is the one on top where they overlap.
    await expect(care.getByRole('heading', { name: 'Trailer care' })).toBeInViewport()
    await care.getByRole('heading', { name: 'Trailer care' }).click()
    await page.keyboard.press('Escape')
    await expect(care).toHaveCount(0)
    await expect(settings(page)).toBeVisible()
    await expect(settings(page).getByRole('heading', { name: 'This repository', level: 3 })).toBeVisible()
    await expect(settings(page).getByRole('button', { name: 'Trailer care…' })).toBeFocused()
  })

  test('the shortcuts open over Settings, and closing them comes back to Keyboard', async ({ page }) => {
    await openSettings(page)
    await section(page, 'Keyboard')
    await settings(page).getByRole('button', { name: 'Customize…' }).click()
    const keys = page.getByRole('dialog', { name: /keyboard shortcuts/i })
    await expect(keys).toBeVisible()
    await expect(settings(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(keys).toHaveCount(0)
    await expect(settings(page).getByRole('heading', { name: 'Keyboard', level: 3 })).toBeVisible()
  })

  test('Escape closes only the panel on top', async ({ page }) => {
    await openSettings(page)
    await section(page, 'Keyboard')
    await settings(page).getByRole('button', { name: 'Customize…' }).click()
    const keys = page.getByRole('dialog', { name: /keyboard shortcuts/i })
    await expect(keys).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(keys).toHaveCount(0)
    await expect(settings(page)).toBeVisible()
    await expect(settings(page).getByRole('button', { name: 'Customize…' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(settings(page)).toHaveCount(0)
  })

  test('Edit git config opens the Git Config tab and closes Settings', async ({ page }) => {
    await openSettings(page)
    await section(page, 'Git and updates')
    await expect(settings(page).getByText('Opens the Git Config tab.', { exact: false })).toBeVisible()
    await settings(page).getByRole('button', { name: 'Edit git config…' }).click()
    await expect(settings(page)).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __active: () => string }).__active())).toBe('gitrevenge:gitconfig')
  })

  test('Trailer care’s own link to git config takes Settings away too', async ({ page }) => {
    await openSettings(page)
    await section(page, 'This repository')
    await settings(page).getByRole('button', { name: 'Trailer care…' }).click()
    const care = page.getByRole('dialog', { name: 'Trailer care' })
    await care.getByRole('button', { name: 'Edit git config…' }).click()
    await expect(care).toHaveCount(0)
    await expect(settings(page)).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __active: () => string }).__active())).toBe('gitrevenge:gitconfig')
  })
})
