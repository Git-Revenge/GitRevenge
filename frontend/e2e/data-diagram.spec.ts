import { expect, test, type Locator, type Page } from '@playwright/test'
import { events, open } from './support'

// A JSON, YAML or TOML file shown as a diagram (#1382). Mermaid's json diagram is marked beta,
// so a change to its syntax could leave these drawings blank or wrong with nothing else
// failing: these draw real files through Mermaid and read the SVG back as text.

const pkg = JSON.stringify(
  { name: 'tidewater', version: '1.9.0', scripts: { dev: 'vite', build: 'vite build' }, dependencies: { luxon: '^3.5.0' } },
  null,
  2,
)

async function show(page: Page, path: string, text: string) {
  await open(page, 'markdownPreview', { responses: { File: { path, text } } })
}

const drawing = (page: Page, path: string) => page.getByRole('img', { name: `${path} drawn as boxes of keys and values` })

/** The SVG behind a drawing. One that doesn't parse fails to decode, and one that does has a size. */
async function svgOf(img: Locator): Promise<string> {
  // Mermaid loads on first use, which takes a moment.
  await expect(img).toBeVisible({ timeout: 30000 })
  const drawn = await img.evaluate(async (el: HTMLImageElement) => {
    await el.decode()
    return { width: el.naturalWidth, src: el.getAttribute('src') ?? '' }
  })
  expect(drawn.width).toBeGreaterThan(0)
  return decodeURIComponent(drawn.src.slice(drawn.src.indexOf(',') + 1))
}

test('a data file opens as a tree, and Diagram draws its keys and values', async ({ page }) => {
  await show(page, 'package.json', pkg)
  const tree = page.getByRole('tree', { name: 'package.json' })
  await expect(tree).toBeVisible()
  await expect(page.getByRole('button', { name: 'Tree', pressed: true })).toBeVisible()

  await page.getByRole('button', { name: 'Diagram' }).click()
  await expect(tree).toBeHidden()
  const svg = await svgOf(drawing(page, 'package.json'))
  for (const text of ['name', 'tidewater', 'scripts', 'vite build', 'dependencies', '^3.5.0']) expect(svg).toContain(`>${text}<`)
  await expect(page.getByText('3 boxes · 7 rows')).toBeVisible()
  // Nothing in the picture can run or link anywhere.
  expect(svg).not.toContain('<script')
  expect(svg).not.toContain('href=')
  expect(await page.evaluate(() => localStorage.getItem('gitrevenge.dataView'))).toBe('diagram')

  await page.getByRole('button', { name: 'Tree' }).click()
  await expect(tree).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('gitrevenge.dataView'))).toBe('tree')
})

test('the choice is remembered for the next data file', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('gitrevenge.dataView', 'diagram'))
  await show(page, 'Cargo.toml', '[package]\nname = "tide"\nversion = "0.3.0"\n\n[dependencies]\nserde = "1"\n')
  const svg = await svgOf(drawing(page, 'Cargo.toml'))
  for (const text of ['package', 'tide', 'dependencies', 'serde']) expect(svg).toContain(`>${text}<`)
})

test('YAML that Mermaid’s own yaml diagram refuses still draws', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('gitrevenge.dataView', 'diagram'))
  // A tag, a ? key and two documents.
  await show(page, 'deploy.yaml', 'name: !!str 12\n? region\n: eu-west\n---\nreplicas: 3\n')
  const svg = await svgOf(drawing(page, 'deploy.yaml'))
  for (const text of ['name', '12', 'region', 'eu-west', 'replicas']) expect(svg).toContain(`>${text}<`)
})

test('a big file opens folded, and Levels shows more or less of it', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('gitrevenge.dataView', 'diagram'))
  // 1 top box, 30 boxes under it and 90 under those: too many to open whole.
  const big = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`pkg${i}`, { main: { file: `m${i}.js` }, dev: { file: 'd.js' }, test: { file: 't.js' } }]))
  await show(page, 'big.json', JSON.stringify(big))
  const img = drawing(page, 'big.json')
  let svg = await svgOf(img)
  await expect(page.getByText('31 of 121 boxes · 120 rows')).toBeVisible()
  expect(svg).toContain('>pkg29<')
  expect(svg).not.toContain('>m0.js<')

  await page.getByRole('button', { name: 'More levels' }).click()
  await expect(page.getByText('121 boxes · 210 rows')).toBeVisible()
  await expect(page.getByRole('button', { name: 'More levels' })).toBeDisabled()
  await expect.poll(async () => (await svgOf(img)).includes('>m0.js<')).toBe(true)

  await page.getByRole('button', { name: 'Fewer levels' }).click()
  await page.getByRole('button', { name: 'Fewer levels' }).click()
  await expect(page.getByText('1 of 121 boxes · 30 rows')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Fewer levels' })).toBeDisabled()
  svg = await svgOf(img)
  expect(svg).toContain('>pkg0<')
})

test('a file too big to draw says so', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('gitrevenge.dataView', 'diagram'))
  const huge = Object.fromEntries(Array.from({ length: 4001 }, (_, i) => [`k${i}`, i]))
  await show(page, 'huge.json', JSON.stringify(huge))
  await expect(page.getByRole('alert')).toContainText('Too big to draw: the top box alone has 4,001 rows')
  await page.getByRole('button', { name: 'Tree' }).click()
  await expect(page.getByRole('tree', { name: 'huge.json' })).toBeVisible()
})

test('a drawing opens fitted; the wheel scrolls, Ctrl with the wheel zooms, a drag pans', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('gitrevenge.dataView', 'diagram'))
  await show(page, 'package.json', pkg)
  const img = drawing(page, 'package.json')
  await svgOf(img)
  const stage = page.getByRole('application', { name: /package\.json as boxes of keys and values/ })
  const zoom = page.getByRole('group', { name: 'Zoom' })
  const imgWidth = () => img.evaluate((el) => (el as HTMLImageElement).width)
  const scrolled = () => stage.evaluate((el) => [el.scrollLeft, el.scrollTop])
  const inside = async () => {
    const [s, i] = [(await stage.boundingBox())!, (await img.boundingBox())!]
    return i.x >= s.x && i.y >= s.y && i.x + i.width <= s.x + s.width && i.y + i.height <= s.y + s.height
  }

  // All of it in view.
  expect(await inside()).toBe(true)
  const fitted = await imgWidth()
  const fittedZoom = await zoom.innerText()

  const box = (await stage.boundingBox())!
  await page.mouse.move(box.x + 100, box.y + 100)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -600)
  await page.keyboard.up('Control')
  await expect.poll(imgWidth).toBeGreaterThan(fitted * 1.5)
  await expect(zoom).not.toHaveText(fittedZoom)

  // Bigger than the stage now: a plain wheel scrolls, and leaves the zoom alone.
  const zoomed = await imgWidth()
  await page.mouse.wheel(0, 200)
  await expect.poll(async () => (await scrolled())[1]).toBeGreaterThan(0)
  expect(await imgWidth()).toBe(zoomed)

  const before = await scrolled()
  await page.mouse.move(box.x + 300, box.y + 200)
  await page.mouse.down()
  // Down, back towards the top: the wheel has scrolled as far down as it goes.
  await page.mouse.move(box.x + 300, box.y + 260)
  await page.mouse.up()
  await expect.poll(scrolled).not.toEqual(before)

  await page.getByRole('button', { name: 'Fit' }).click()
  await expect.poll(inside).toBe(true)

  // The keyboard does the same once the drawing has focus, and the bar's buttons too.
  await stage.focus()
  await page.keyboard.press('+')
  await expect.poll(imgWidth).toBeGreaterThan(fitted)
  await page.keyboard.press('0')
  await expect.poll(imgWidth).toBe(fitted)
  await zoom.getByRole('button', { name: 'Zoom in' }).click()
  await expect.poll(imgWidth).toBeGreaterThan(fitted)
})

test('a drawing too tall to fit readably opens at its top box', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('gitrevenge.dataView', 'diagram'))
  const tall = JSON.stringify({ items: Array.from({ length: 200 }, (_, i) => ({ id: i, name: `item ${i}` })) })
  await show(page, 'tall.json', tall)
  await svgOf(drawing(page, 'tall.json'))
  const stage = page.getByRole('application', { name: /tall\.json as boxes/ })
  await expect(page.getByRole('group', { name: 'Zoom' })).toContainText('60%')
  // Scrolled to the left edge, halfway down, where a left-to-right drawing has its top box.
  const [left, top, most] = await stage.evaluate((el) => [el.scrollLeft, el.scrollTop, el.scrollHeight - el.clientHeight])
  expect(left).toBe(0)
  expect(most).toBeGreaterThan(0)
  expect(Math.abs(top - most / 2)).toBeLessThan(2)
})

test('the dark theme draws dark boxes', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('gitrevenge.dataView', 'diagram'))
  await show(page, 'package.json', pkg)
  const light = await svgOf(drawing(page, 'package.json'))
  // As the app's theme sets it (theme.svelte.ts); a drawing takes its colours from the tokens.
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
  await expect.poll(async () => (await svgOf(drawing(page, 'package.json'))) !== light, { timeout: 30000 }).toBe(true)
  const dark = await svgOf(drawing(page, 'package.json'))
  await page.evaluate(() => (document.documentElement.dataset.theme = 'light'))
  await expect.poll(async () => (await svgOf(drawing(page, 'package.json'))) !== dark, { timeout: 30000 }).toBe(true)
})

test('a file that doesn’t parse says why, in Diagram too', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('gitrevenge.dataView', 'diagram'))
  await show(page, 'broken.json', '{"a": ')
  await expect(page.getByRole('alert')).toContainText("Couldn't parse this file")
})

// #1383: what this version changed, and what the search finds, painted in the drawing.
test.describe('painting', () => {
  const old = JSON.stringify({ name: 'tidewater', version: '1.8.0', scripts: { dev: 'vite', test: 'vitest' }, dependencies: { luxon: '^3.5.0' } })
  const now = JSON.stringify({ name: 'tidewater', version: '1.9.0', scripts: { dev: 'vite', build: 'vite build' }, dependencies: { luxon: '^3.5.0' } })
  // Painted rows are outlined in the light window's --link and --accent-a (#1393).
  const ROSE = /class="json-row-bkg"[^>]*stroke="#c90060"/
  const TEAL = /class="json-row-bkg"[^>]*stroke="#1a5b6e"/

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('gitrevenge.dataView', 'diagram'))
  })

  test('rows this version changed or added are painted, and Changes turns it off', async ({ page }) => {
    await open(page, 'markdownPreview', { responses: { File: { path: 'package.json', text: now, oldText: old } } })
    const img = drawing(page, 'package.json')
    expect(await svgOf(img)).toMatch(ROSE)
    await expect(page.getByText('1 changed · 1 added · 1 removed')).toBeVisible()

    const toggle = page.getByRole('button', { name: 'Changes' })
    await expect(toggle).toHaveAttribute('aria-pressed', 'true')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await expect.poll(async () => ROSE.test(await svgOf(img))).toBe(false)
  })

  test('a file with nothing to compare has no Changes switch', async ({ page }) => {
    await open(page, 'markdownPreview', { responses: { File: { path: 'package.json', text: now } } })
    await svgOf(drawing(page, 'package.json'))
    await expect(page.getByRole('button', { name: 'Changes' })).toHaveCount(0)
  })

  test('the search paints what it finds, and keeps the search when switching views', async ({ page }) => {
    await open(page, 'markdownPreview', { responses: { File: { path: 'package.json', text: now } } })
    const img = drawing(page, 'package.json')
    await svgOf(img)
    await page.getByRole('searchbox', { name: 'Search keys and values' }).fill('LUXON')
    await expect(page.getByText('1 match', { exact: true })).toBeVisible()
    await expect.poll(async () => TEAL.test(await svgOf(img))).toBe(true)

    await page.getByRole('button', { name: 'Tree' }).click()
    await expect(page.getByRole('searchbox', { name: 'Search keys and values' })).toHaveValue('LUXON')
    await expect(page.getByRole('treeitem')).toHaveCount(3)
  })

  test('a match inside a folded box opens it', async ({ page }) => {
    const big = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`pkg${i}`, { main: { file: `m${i}.js` }, dev: { file: 'd.js' }, test: { file: 't.js' } }]))
    await open(page, 'markdownPreview', { responses: { File: { path: 'big.json', text: JSON.stringify(big) } } })
    const img = drawing(page, 'big.json')
    expect(await svgOf(img)).not.toContain('>m7.js<')
    await page.getByRole('searchbox', { name: 'Search keys and values' }).fill('m7.js')
    await expect.poll(async () => (await svgOf(img)).includes('>m7.js<')).toBe(true)
    // The level stays where it was: only the boxes holding the match opened.
    await expect(page.getByText('31 of 121 boxes · 120 rows')).toBeVisible()
    expect(await svgOf(img)).not.toContain('>m8.js<')
  })
})

// #1384: a container row's menu, to draw from that row down or copy its path.
test.describe('from here', () => {
  const lock = JSON.stringify({
    name: 'tidewater',
    packages: {
      '': { name: 'tidewater', version: '1.9.0' },
      'node_modules/mermaid': { version: '13.0.0', dependencies: { dompurify: '^3.2.0', marked: '^16.0.0' } },
    },
  })
  const row = (page: Page, key: string) => page.getByRole('treeitem').filter({ has: page.locator('.key', { hasText: new RegExp(`^${key}$`) }) })

  test('the menu opens on a right click, draws only that part, and Whole file goes back', async ({ page }) => {
    await open(page, 'markdownPreview', { responses: { File: { path: 'package-lock.json', text: lock } } })
    await row(page, 'node_modules/mermaid').click({ button: 'right' })
    await expect(page.getByRole('menuitem')).toHaveText(['Show as a diagram from here', 'Copy path'])
    await page.getByRole('menuitem', { name: 'Show as a diagram from here' }).click()

    await expect(page.getByRole('button', { name: 'Diagram' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('From packages › node_modules/mermaid')).toBeVisible()
    const part = drawing(page, 'package-lock.json › packages › node_modules/mermaid')
    const svg = await svgOf(part)
    expect(svg).toContain('>dompurify<')
    expect(svg).not.toContain('>tidewater<')

    await page.getByRole('button', { name: 'Whole file' }).click()
    expect(await svgOf(drawing(page, 'package-lock.json'))).toContain('>tidewater<')
    await expect(page.getByText(/^From /)).toHaveCount(0)
  })

  test('the menu opens from the keyboard too, and only on boxes', async ({ page }) => {
    await open(page, 'markdownPreview', { responses: { File: { path: 'package-lock.json', text: lock } } })
    await row(page, 'dependencies').getByRole('button').focus()
    await page.keyboard.press('Shift+F10')
    await expect(page.getByRole('menuitem')).toHaveText(['Show as a diagram from here', 'Copy path'])
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toHaveCount(0)

    await row(page, 'packages').getByRole('button').focus()
    await page.keyboard.press('ContextMenu')
    await expect(page.getByRole('menu')).toBeVisible()
    await page.keyboard.press('Escape')

    // A value has no menu of its own.
    await row(page, 'version').first().click({ button: 'right' })
    await expect(page.getByRole('menu')).toHaveCount(0)
  })

  test('Copy path copies the path as the tree writes it', async ({ page }) => {
    await open(page, 'markdownPreview', { responses: { File: { path: 'package-lock.json', text: lock } } })
    await row(page, 'node_modules/mermaid').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Copy path' }).click()
    await expect.poll(async () => (await events(page, 'copy')).at(-1)).toEqual(['$.packages["node_modules/mermaid"]'])
  })

  test('drawn from here, search and changes work on that part', async ({ page }) => {
    const old = JSON.stringify({ name: 'tidewater', packages: { 'node_modules/mermaid': { version: '12.0.0', dependencies: { dompurify: '^3.2.0' } } } })
    await open(page, 'markdownPreview', { responses: { File: { path: 'package-lock.json', text: lock, oldText: old } } })
    await row(page, 'node_modules/mermaid').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Show as a diagram from here' }).click()
    await svgOf(drawing(page, 'package-lock.json › packages › node_modules/mermaid'))
    // version changed, marked added; nothing removed inside this part.
    await expect(page.getByText('1 changed · 1 added', { exact: true })).toBeVisible()
    await page.getByRole('searchbox', { name: 'Search keys and values' }).fill('marked')
    await expect(page.getByText('1 match', { exact: true })).toBeVisible()
  })
})
