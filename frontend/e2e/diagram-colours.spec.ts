import { expect, test, type Locator, type Page } from '@playwright/test'
import { open } from './support'

// Mermaid drawings in the app's own colours (#1393): read from the tokens where a drawing sits,
// so they follow light or dark, the UI theme, and the code colours' ground, and are drawn again
// when any of those change. A drawing is an image; these read its SVG back as text.

const pkg = JSON.stringify({ name: 'tidewater', scripts: { dev: 'vite' } })
const readme = '# Alerts\n\n```mermaid\nflowchart LR\n  A[Reading] --> B{Too windy?}\n  B -->|yes| C[Send an alert]\n```\n'

async function svgOf(img: Locator): Promise<string> {
  await expect(img).toBeVisible({ timeout: 30000 })
  const src = await img.evaluate(async (el: HTMLImageElement) => {
    await el.decode()
    return el.getAttribute('src') ?? ''
  })
  return decodeURIComponent(src.slice(src.indexOf(',') + 1)).toLowerCase()
}

/** A token as the window has it at el's place, as #rrggbb. */
const token = (page: Page, name: string, selector = 'html') =>
  page.evaluate(
    ([n, s]) => {
      const probe = document.createElement('span')
      document.querySelector(s)!.appendChild(probe)
      probe.style.color = `var(${n})`
      const [r, g, b] = getComputedStyle(probe).color.match(/[\d.]+/g)!.map(Number)
      probe.remove()
      return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
    },
    [name, selector] as const,
  )

const setRoot = (page: Page, attrs: Record<string, string | null>) =>
  page.evaluate((a) => {
    for (const [k, v] of Object.entries(a)) {
      if (v === null) delete document.documentElement.dataset[k]
      else document.documentElement.dataset[k] = v
    }
  }, attrs)

test.describe('the data diagram', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('gitrevenge.dataView', 'diagram'))
    await open(page, 'markdownPreview', { responses: { File: { path: 'package.json', text: pkg } } })
  })
  const img = (page: Page) => page.getByRole('img', { name: 'package.json drawn as boxes of keys and values' })

  test('takes the window’s colours, light and dark', async ({ page }) => {
    await setRoot(page, { theme: 'light' })
    let svg = await svgOf(img(page))
    expect(svg).toContain(await token(page, '--paper-warm'))
    expect(svg).toContain(await token(page, '--accent-a'))
    expect(svg).toContain(await token(page, '--lane-1'))
    // The first lane's rose is kept for what changed (#1401).
    expect(svg).not.toContain(await token(page, '--lane-0'))

    await setRoot(page, { theme: 'dark' })
    const lane = await token(page, '--lane-1')
    await expect.poll(async () => (svg = await svgOf(img(page))).includes(lane), { timeout: 30000 }).toBe(true)
    expect(svg).toContain(await token(page, '--paper-warm'))
  })

  test('follows the UI theme', async ({ page }) => {
    await setRoot(page, { theme: 'light' })
    const ink = await svgOf(img(page))
    await setRoot(page, { uiTheme: 'corporate' })
    const lane = await token(page, '--lane-1')
    expect(ink).not.toContain(lane)
    await expect.poll(async () => (await svgOf(img(page))).includes(lane), { timeout: 30000 }).toBe(true)
  })

  test('on a dark code ground in a light window, is dark', async ({ page }) => {
    await setRoot(page, { theme: 'light' })
    await svgOf(img(page))
    // As in a diff's file preview, whose body is the code ground.
    await page.evaluate(() => document.getElementById('host')!.classList.add('code-ground'))
    await setRoot(page, { codeGround: 'dark' })
    const ground = await token(page, '--paper-warm', '#host')
    expect(ground).not.toBe(await token(page, '--paper-warm'))
    await expect.poll(async () => (await svgOf(img(page))).includes(ground), { timeout: 30000 }).toBe(true)
  })
})

test('a Mermaid diagram in Markdown takes the window’s colours too', async ({ page }) => {
  await open(page, 'markdownPreview', { responses: { File: { path: 'README.md', text: readme } } })
  await setRoot(page, { theme: 'light' })
  const img = page.getByRole('img', { name: 'Mermaid diagram' })
  expect(await svgOf(img)).toContain(await token(page, '--paper-warm'))
  await setRoot(page, { theme: 'dark' })
  const raised = await token(page, '--paper-warm')
  await expect.poll(async () => (await svgOf(img)).includes(raised), { timeout: 30000 }).toBe(true)
})
