import { expect, test, type Page } from '@playwright/test'
import { open } from './support'

// #1106: zoomed in, a dialog still fits the window, with its top and its foot in reach. The
// zoom is CSS zoom on the root, which used to scale the 100vh a dialog is held to as well.

const shell = (zoom: number) => ({
  graphRows: 4,
  responses: {
    Environment: { gitVersion: '2.50.0', gitPath: 'git', lfsVersion: '', minVersion: '2.30.0', problem: '' },
    Version: '1.2.3',
    RestoreSession: {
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
    },
    Refs: [],
    CommitSignatures: [],
    Preferences: { theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: '/usr/bin/git', cloneDir: '', zoom },
    RepoPreferences: { kinds: [], hide: [], hideKinds: [], showKinds: [], foldableKinds: [], botAuthors: [], builtInBotAuthor: '*[bot]', cleanupOnPull: false, syncNotes: false },
  },
})

/** The box an element draws in, in the window's own pixels. */
const box = async (page: Page, name: string) => (await page.getByRole('dialog', { name }).boundingBox())!

for (const zoom of [100, 125, 150]) {
  test(`at ${zoom}% Settings fits a small window, top to foot`, async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 640 })
    await open(page, 'app', shell(zoom))
    await expect(page.getByRole('navigation', { name: 'Open repositories' }).getByText('tidewater')).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.documentElement.style.zoom)).toBe(zoom === 100 ? '' : `${zoom}%`)
    await page.keyboard.press('Control+Comma')
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await expect(settings).toBeVisible()

    const b = await box(page, 'Settings')
    expect(b.y).toBeGreaterThanOrEqual(0)
    expect(b.x).toBeGreaterThanOrEqual(0)
    expect(b.y + b.height).toBeLessThanOrEqual(640)
    expect(b.x + b.width).toBeLessThanOrEqual(1024)
    // Its title at the top and the saved line at its foot are both on screen.
    await expect(settings.getByRole('heading', { name: 'Settings', level: 2 })).toBeInViewport({ ratio: 1 })
    await expect(settings.getByRole('status').filter({ hasText: 'Changes are saved as you make them.' })).toBeInViewport({ ratio: 1 })
  })
}

test('a long section scrolls inside the panel at 150%, and its last row can be reached', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 640 })
  await open(page, 'app', shell(150))
  await expect(page.getByRole('navigation', { name: 'Open repositories' }).getByText('tidewater')).toBeVisible()
  await page.keyboard.press('Control+Comma')
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Git and updates', exact: true }).click()
  const last = settings.getByRole('button', { name: 'Edit git config…' })
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport({ ratio: 1 })
  const b = await box(page, 'Settings')
  expect(b.y + b.height).toBeLessThanOrEqual(640)
})
