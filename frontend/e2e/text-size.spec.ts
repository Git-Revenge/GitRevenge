import { expect, test, type Page } from '@playwright/test'
import { branch, calls, events, open } from './support'

// #1116: Interface text, Default, Larger and Largest. The app's own words grow, and the graph
// grows as a unit: its rows, lanes, avatars and text, with clicks landing on the row under the
// pointer, at any zoom.

const prefs = (over: Record<string, unknown> = {}) => ({ theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: '/usr/bin/git', cloneDir: '', zoom: 100, textSize: 100, ...over })

test.describe('the Interface text row', () => {
  test('starts at Default, and a step takes effect at once and saves that one setting', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    const group = page.getByRole('group', { name: 'Interface text' })
    await expect(group.getByRole('button')).toHaveText(['Default', 'Larger', 'Largest'])
    await expect(group.getByRole('button', { name: 'Default' })).toHaveAttribute('aria-pressed', 'true')
    await group.getByRole('button', { name: 'Largest' }).click()
    await expect.poll(async () => (await calls(page, 'SetPreference')).map((c) => [c[1], (c[0] as { textSize: number }).textSize])).toEqual([['textSize', 125]])
    await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--ui-scale'))).toBe('1.25')
    await expect.poll(() => page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize))).toBe(17.5)
    await expect(page.getByRole('status').filter({ hasText: 'Interface text: saved.' })).toBeVisible()
  })

  test('Undo goes back to the size before', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs({ textSize: 112 }) } })
    const group = page.getByRole('group', { name: 'Interface text' })
    await expect(group.getByRole('button', { name: 'Larger' })).toHaveAttribute('aria-pressed', 'true')
    await group.getByRole('button', { name: 'Default' }).click()
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(group.getByRole('button', { name: 'Larger' })).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--ui-scale'))).toBe('1.12')
  })

  test('arrow keys move along the steps', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    const group = page.getByRole('group', { name: 'Interface text' })
    await group.getByRole('button', { name: 'Default' }).focus()
    await page.keyboard.press('ArrowRight')
    await expect(group.getByRole('button', { name: 'Larger' })).toHaveAttribute('aria-pressed', 'true')
  })

  test('a search for bigger text finds it', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    await page.getByRole('searchbox', { name: 'Search settings' }).fill('larger')
    await expect(page.getByRole('group', { name: 'Interface text' })).toBeVisible()
  })
})

// The graph: rows by different authors a minute apart, each a whole 52px timeline row.
const id = (i: number) => String(i).padStart(40, '0')
const rows = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ index: i, col: 0, color: 0, up: i ? [{ from: 0, to: 0, color: 0 }] : [], down: [{ from: 0, to: 0, color: 0 }], width: 1, id: id(i), parents: 1, author: `Author ${i}`, authorTime: 1793500000 - i * 60, subject: `Commit ${i}` }))
const ROW = 52
const graph = (over: Record<string, unknown>) => ({ graphData: rows(10), responses: { Refs: [{ ...branch('main', { head: true }), commit: id(0) }], CommitSignatures: [], CommitNotes: [], Preferences: prefs(over) } })
const lastSelected = async (page: Page) => ((await events(page, 'select')).at(-1)?.[0] as { index: number } | undefined)?.index

/** The day's line above the first row. */
const DAY = 26
/** Clicks the middle of commit i's row, drawn `scale` times larger than it's laid out. */
async function clickRow(page: Page, i: number, scale: number) {
  const box = (await page.locator('.scroller').boundingBox())!
  await page.mouse.click(box.x + 300, box.y + (DAY + i * ROW + ROW / 2) * scale)
}

test.describe('the graph at each size', () => {
  test.use({ timezoneId: 'UTC' })
  for (const [size, scale] of [
    [100, 1],
    [112, 1.12],
    [125, 1.25],
  ] as const) {
    test(`at ${size}% its rows are ${Math.round(ROW * scale)}px, and a click takes the row under it`, async ({ page }) => {
      await open(page, 'graph', graph({ textSize: size }))
      await expect(page.locator('.scroller')).toBeVisible()
      // The rows are laid out at 52px and drawn larger.
      const ratio = await page.locator('.viewport').evaluate((el) => el.getBoundingClientRect().width / (el as HTMLElement).offsetWidth)
      expect(ratio).toBeCloseTo(scale, 2)
      for (const i of [1, 4, 7]) {
        await clickRow(page, i, scale)
        await expect.poll(() => lastSelected(page)).toBe(i)
      }
    })
  }

  test('a click takes the right row with the app zoomed too, the two multiplied', async ({ page }) => {
    await open(page, 'graph', graph({ zoom: 150, textSize: 125 }))
    await expect(page.locator('.scroller')).toBeVisible()
    for (const i of [2, 5]) {
      await clickRow(page, i, 1.5 * 1.25)
      await expect.poll(() => lastSelected(page)).toBe(i)
    }
  })

  test('the canvas draws at the scale it is shown, so its text stays sharp', async ({ page }) => {
    await open(page, 'graph', graph({ textSize: 125 }))
    const canvas = page.locator('.viewport canvas').first()
    await expect(canvas).toBeVisible()
    const { pixels, css } = await canvas.evaluate((c: HTMLCanvasElement) => ({ pixels: c.width, css: c.offsetWidth }))
    expect(pixels / css).toBeCloseTo(1.25, 1)
  })
})

// Nothing runs off at any step, on its own or with the app zoomed too, in a small window.
const shell = (over: Record<string, unknown>) => ({
  graphRows: 6,
  responses: {
    Environment: { gitVersion: '2.50.0', gitPath: 'git', lfsVersion: '', minVersion: '2.30.0', problem: '' },
    Version: '1.2.3',
    RestoreSession: { tabs: [{ path: '/r', name: 'tidewater', head: 'main' }], active: '/r', failed: [], configTabId: 'gitrevenge:gitconfig', configTab: '', insightsTabId: 'gitrevenge:insights', insightsTab: '', ignoreTabId: 'gitrevenge:ignore', ignoreTab: '', peopleTabId: 'gitrevenge:people', peopleTab: '' },
    Refs: [],
    CommitSignatures: [],
    Preferences: prefs(over),
    CommitDetail: { commit: { id: id(1), subject: 'Calibrate the tide gauge before the spring run, and log why the offset was reset', body: 'Readings drifted 4cm on the north pier.', trailers: [], parents: [id(2)], author: { name: 'Sarah Lind', email: 'sarah@tidewater.example', time: 1793500000 }, committer: { name: 'Sarah Lind', email: 'sarah@tidewater.example', time: 1793500000 } }, files: [{ path: 'internal/tides/forecast.go', status: 'M', added: 4, removed: 2 }] },
    RepoPreferences: { kinds: [], hide: [], hideKinds: [], showKinds: [], foldableKinds: [], botAuthors: [], builtInBotAuthor: '*[bot]', cleanupOnPull: false, syncNotes: false },
  },
})

for (const [size, zoom] of [
  [112, 100],
  [125, 100],
  [125, 150],
] as const) {
  test(`at ${size}% text and ${zoom}% zoom nothing runs off a small window`, async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 640 })
    await open(page, 'app', shell({ textSize: size, zoom }))
    await expect(page.getByRole('navigation', { name: 'Open repositories' }).getByText('tidewater')).toBeVisible()
    // The window doesn't scroll sideways, and nothing in the sidebar that scrolls has to scroll
    // sideways: names fit or cut short.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const spilling = await page.locator('aside.sidebar').evaluate((sb) =>
      [sb, ...sb.querySelectorAll('*')].filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1).map((el) => el.className),
    )
    expect(spilling).toEqual([])
    // A commit's details beside the graph wrap or cut short too.
    // A raw click: Playwright's own waits on an element inside a CSS-zoomed box never settle.
    const sb = (await page.locator('.scroller').boundingBox())!
    // Under the uncommitted changes' row and the day's line: the first commit's middle.
    await page.mouse.click(sb.x + 150, sb.y + (ROW + DAY + ROW / 2) * (size / 100) * (zoom / 100))
    const panel = page.getByRole('complementary', { name: 'Commit details' })
    await expect(panel).toBeVisible()
    const panelSpill = await panel.evaluate((p) => [p, ...p.querySelectorAll('*')].filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1).map((el) => el.className))
    expect(panelSpill).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    // Settings fits, top to foot.
    await page.keyboard.press('Control+Comma')
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await expect(settings).toBeVisible()
    const b = (await settings.boundingBox())!
    expect(b.y).toBeGreaterThanOrEqual(0)
    expect(b.y + b.height).toBeLessThanOrEqual(640)
    expect(b.x + b.width).toBeLessThanOrEqual(1024)
    await expect(settings.getByRole('status').filter({ hasText: 'Changes are saved as you make them.' })).toBeInViewport({ ratio: 1 })
    await expect(settings.getByRole('group', { name: 'Interface text' }).getByRole('button', { name: size === 112 ? 'Larger' : 'Largest' })).toHaveAttribute('aria-pressed', 'true')
  })
}
