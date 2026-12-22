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
  /** The part of the drawing that is one row. */
  const rowOf = (svg: string, path: string) => {
    const from = svg.indexOf(`<g class="json-row" data-id="${path}"`)
    expect(from, path).toBeGreaterThan(-1)
    const to = svg.indexOf('<g class="json-', from + 1)
    return svg.slice(from, to < 0 ? undefined : to)
  }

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

  // #1401: each kind of change is told by more than its colour.
  test('a changed row reads old → new, a removed one is struck through, and Changes off draws the latest', async ({ page }) => {
    await open(page, 'markdownPreview', { responses: { File: { path: 'package.json', text: now, oldText: old } } })
    const img = drawing(page, 'package.json')
    const svg = await svgOf(img)
    expect(svg).toContain('>1.8.0 → 1.9.0<')
    expect(rowOf(svg, 'version')).toMatch(/class="json-row-bkg"[^>]*fill="none" stroke="#c90060"/)
    expect(rowOf(svg, 'scripts.build')).toMatch(/class="json-row-bkg"[^>]*fill="#[0-9a-f]{6}" stroke="#c90060"/)
    expect(rowOf(svg, 'scripts.test')).toMatch(/stroke-dasharray="4 3"/)
    expect(rowOf(svg, 'scripts.test')).toMatch(/text-decoration="line-through"[^>]*>vitest</)
    // It holds two scripts now, whatever is drawn.
    expect(rowOf(svg, 'scripts')).toContain('>{2 keys}<')
    // Rows drawn back in count as rows drawn.
    await expect(page.getByText('3 boxes · 8 rows')).toBeVisible()

    // The search finds what was taken out, while it's drawn.
    const search = page.getByRole('searchbox', { name: 'Search keys and values' })
    await search.fill('vitest')
    await expect(page.getByText('1 match', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Changes' }).click()
    await expect(page.getByText('No matches', { exact: true })).toBeVisible()
    await expect(page.getByText('3 boxes · 7 rows')).toBeVisible()
    await expect.poll(async () => (await svgOf(img)).includes('→')).toBe(false)
    expect(await svgOf(img)).not.toContain('>vitest<')
    await expect(page.getByRole('button', { name: /^Fit/ })).toHaveAttribute('aria-pressed', 'true')
  })

  test('taking one item out of a list marks only that item, and the rest keep their numbers', async ({ page }) => {
    const item = (name: string, speed: number) => ({ name, speed })
    const before = { tides: [item('M2', 28.9), item('S2', 30), item('K1', 15)], tags: ['a', 'b', 'c'], gone: { deep: { x: 1 } } }
    const after = { tides: [item('M2', 28.9), item('K1', 15)], tags: ['b', 'c'] }
    await open(page, 'markdownPreview', { responses: { File: { path: 'tides.json', text: JSON.stringify(after), oldText: JSON.stringify(before) } } })
    const svg = await svgOf(drawing(page, 'tides.json'))
    await expect(page.getByText('3 removed', { exact: true })).toBeVisible()
    expect(svg.match(/class="json-header"[^>]*>tides\[\d\]</g)?.map((m) => [m.includes('line-through'), m.slice(-9, -1)])).toEqual([
      [false, 'tides[0]'],
      [true, 'tides[1]'],
      [false, 'tides[1]'],
    ])
    expect(rowOf(svg, 'tags')).toContain('>[2 items]<')
    expect(rowOf(svg, 'tags[0]')).toMatch(/line-through"[^>]*>0</)
    expect(rowOf(svg, 'tags[1]')).toMatch(/json-index"[^>]*>0</)
    // The row a removed box hangs from is struck through with it, and so is what's inside.
    for (const path of ['gone', 'gone.deep', 'gone.deep.x']) expect(rowOf(svg, path)).toContain('text-decoration="line-through"')
    expect(rowOf(svg, 'tides')).not.toContain('line-through')
  })

  test('a drawing the removed rows would make too big leaves them out and says so', async ({ page }) => {
    const many = Object.fromEntries(Array.from({ length: 4100 }, (_, i) => [`k${i}`, i]))
    await open(page, 'markdownPreview', { responses: { File: { path: 'big.json', text: '{"a":2}', oldText: JSON.stringify({ a: 1, ...many }) } } })
    const svg = await svgOf(drawing(page, 'big.json'))
    expect(svg).toContain('>1 → 2<')
    expect(svg).not.toContain('>k7<')
    await expect(page.getByText('1 changed · 4,100 removed, too many to draw')).toBeVisible()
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
    expect(await svgOf(img)).not.toContain('>null<')
  })

  // #1411: what a level folds away was drawn as null. Every value here is a word, so a null in
  // the drawing is one the file doesn't hold.
  test('a folded box is never drawn as nulls, beside a change or in a list of objects', async ({ page }) => {
    const workflow = (step: string) => ({
      jobs: {
        build: { steps: [{ uses: 'checkout' }, { run: step, env: { CI: 'yes' } }], perms: { contents: 'read' } },
        release: { strategy: { fast: 'no', matrix: { os: ['linux'] } }, perms: { contents: 'write' } },
      },
      ...Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`pad${i}`, { a: { b: 'c' } }])),
    })
    await open(page, 'markdownPreview', { responses: { File: { path: 'release.json', text: JSON.stringify(workflow('new')), oldText: JSON.stringify(workflow('old')) } } })
    const img = drawing(page, 'release.json')
    await svgOf(img)
    for (const levels of ['1 level', '2 levels', '3 levels', '4 levels', '5 levels', 'All 6 levels']) {
      await page.getByRole('button', { name: /^Levels: / }).click()
      await page.getByRole('menuitemradio', { name: new RegExp(`^${levels}`) }).click()
      const shown = levels.startsWith('All') ? /^Levels: all 6/ : new RegExp(`^Levels: ${levels[0]} of 6`)
      await expect(page.getByRole('button', { name: shown })).toBeVisible()
      // The level's drawing has come once it's the one that says so.
      await expect(page.locator('.diagram .visually-hidden[aria-live]')).toContainText(levels.startsWith('All') ? 'All levels:' : `${levels}:`)
      const svg = await svgOf(img)
      expect(svg, levels).toContain('>old → new<')
      expect(svg, levels).not.toContain('>null<')
      // Folded rows say how much they hold, and wear Mermaid's three dots.
      if (!levels.startsWith('All')) expect(svg, levels).toContain('class="json-collapsed-dot"')
    }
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

// #1395: the drawing's own header. One tab stop with the arrow keys inside it, steppers whose
// values open a menu, and reasons for a step that can't go further that a keyboard can reach.
test.describe('the bar', () => {
  // Four boxes, one inside the next: few enough to open with every level drawn.
  const nested = JSON.stringify({ a: { b: { c: { d: 1 } } }, e: 2 })
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('gitrevenge.dataView', 'diagram'))
  })

  test('is one tab stop, and the arrow keys move along it', async ({ page }) => {
    await show(page, 'n.json', nested)
    await svgOf(drawing(page, 'n.json'))
    const bar = page.getByRole('toolbar', { name: 'Drawing' })
    await expect(bar.locator('[tabindex="0"]')).toHaveCount(1)
    await page.getByRole('button', { name: 'Fewer levels' }).focus()
    await page.keyboard.press('ArrowRight')
    await expect(page.getByRole('button', { name: /^Levels: all 4/ })).toBeFocused()
    await page.keyboard.press('End')
    await expect(page.getByRole('button', { name: /^Fit/ })).toBeFocused()
    await page.keyboard.press('Home')
    await expect(page.getByRole('button', { name: 'Fewer levels' })).toBeFocused()
    await expect(bar.locator('[tabindex="0"]')).toHaveCount(1)
  })

  test('at a limit a step stays reachable and says why', async ({ page }) => {
    await show(page, 'n.json', nested)
    await svgOf(drawing(page, 'n.json'))
    const more = page.getByRole('button', { name: 'More levels' })
    await expect(more).toHaveAttribute('aria-disabled', 'true')
    await more.focus()
    await expect(more).toBeFocused()
    await expect(more).toHaveAccessibleDescription('Every level is showing')
    await expect(page.getByRole('tooltip')).toHaveClass(/shown/)
    // Pressing it does nothing.
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: /^Levels: all 4/ })).toBeVisible()
  })

  test('a value opens a menu to pick from, by pointer or keyboard', async ({ page }) => {
    await show(page, 'n.json', nested)
    await svgOf(drawing(page, 'n.json'))
    await page.getByRole('button', { name: /^Levels: all 4/ }).click()
    await expect(page.getByRole('menuitemradio')).toHaveText([/^\s*1 level1 of 4/, /^\s*2 levels2 of 4/, /^\s*3 levels3 of 4/, /^\s*All 4 levels4 boxes/])
    const all = page.getByRole('menuitemradio', { name: /^All 4 levels/ })
    await expect(all).toHaveAttribute('aria-checked', 'true')
    await expect(all).toBeFocused()
    await page.getByRole('menuitemradio', { name: /^2 levels/ }).click()
    const value = page.getByRole('button', { name: /^Levels: 2 of 4/ })
    await expect(value).toBeVisible()
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(page.getByText('2 of 4 boxes · 3 rows')).toBeVisible()

    await value.focus()
    await page.keyboard.press('ArrowDown')
    await expect(page.getByRole('menuitemradio', { name: /^2 levels/ })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(value).toBeFocused()

    // Zoom's menu, and Fit pressed only while all of it is in view.
    const fit = page.getByRole('button', { name: /^Fit/ })
    await expect(fit).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: /^Zoom: / }).click()
    await page.getByRole('menuitemradio', { name: '200%' }).click()
    await expect(page.getByRole('button', { name: /^Zoom: 200 percent/ })).toBeVisible()
    await expect(fit).toHaveAttribute('aria-pressed', 'false')
    await fit.click()
    await expect(fit).toHaveAttribute('aria-pressed', 'true')
  })

  test('[ and ] show fewer and more levels from the drawing', async ({ page }) => {
    await show(page, 'n.json', nested)
    await svgOf(drawing(page, 'n.json'))
    await page.getByRole('application', { name: /n\.json as boxes/ }).focus()
    await page.keyboard.press('[')
    await expect(page.getByRole('button', { name: /^Levels: 3 of 4/ })).toBeVisible()
    await page.keyboard.press(']')
    await expect(page.getByRole('button', { name: /^Levels: all 4/ })).toBeVisible()
  })

  test('marks folded away get a button that opens enough levels', async ({ page }) => {
    // 100 boxes of 50 rows two levels down: opening every box a match is in would draw 5,200
    // rows, more than a drawing holds, so the boxes stay folded.
    const deep = JSON.stringify(
      Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`k${i}`, { inner: Object.fromEntries(Array.from({ length: 50 }, (_, j) => [`x${j}`, j])) }])),
    )
    await show(page, 'deep.json', deep)
    await svgOf(drawing(page, 'deep.json'))
    await expect(page.getByRole('button', { name: /^Levels: 1 of 3/ })).toBeVisible()
    await page.getByRole('searchbox', { name: 'Search keys and values' }).fill('x1')
    await expect(page.getByText('1,100 matches', { exact: true })).toBeVisible()
    const show2 = page.getByRole('button', { name: '1,100 matches in folded boxes. Show 2 levels' })
    await expect(show2).toHaveText('1,100 matches folded · Show')
    await show2.click()
    await expect(page.getByRole('button', { name: /^Levels: 2 of 3/ })).toBeVisible()
    // Every level would be too much to draw: the bar says so and points at Tree.
    await expect(page.getByText('1,100 matches in boxes too deep to draw: Tree shows them')).toBeVisible()
  })
})
