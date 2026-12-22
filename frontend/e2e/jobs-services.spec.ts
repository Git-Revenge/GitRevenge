import { expect, test, type Locator, type Page } from '@playwright/test'
import { open } from './support'

// #1386: a workflow drawn as its jobs, and a Compose file as its services, beside the tree and
// the diagram. These draw through Mermaid and read the SVG back as text.

const WF = '.github/workflows/ci.yml'
const old = 'on: push\njobs:\n  lint: { runs-on: ubuntu-latest }\n  build: { runs-on: ubuntu-latest }\n  test: { needs: build, runs-on: ubuntu-latest }\n'
const now = 'on: push\njobs:\n  build: { runs-on: ubuntu-24.04 }\n  test: { needs: build, runs-on: ubuntu-latest }\n  ship: { needs: [build, test], if: "github.ref == \'x\'", uses: ./.github/workflows/ship.yml }\n'
const compose = 'services:\n  web: { build: ./web, depends_on: { db: { condition: service_healthy } } }\n  db: { image: "postgres:17" }\n'

const show = (page: Page, path: string, text: string, oldText?: string) => open(page, 'markdownPreview', { responses: { File: { path, text, oldText } } })
const view = (page: Page, name: string) => page.getByRole('group', { name: 'Show as' }).getByRole('button', { name, exact: true })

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

test('a workflow opens as a tree, and Jobs draws its jobs', async ({ page }) => {
  await show(page, WF, now)
  await expect(view(page, 'Tree')).toHaveAttribute('aria-pressed', 'true')
  await view(page, 'Jobs').click()
  const svg = await svgOf(page.getByRole('img', { name: `${WF} drawn as jobs` }))
  for (const text of ['build', 'test', 'ship', '24.04']) expect(svg).toContain(text)
  expect(svg).not.toContain('<script')
  expect(svg).not.toContain('href=')
  await expect(page.getByText('3 jobs · on push')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Changes' })).toHaveCount(0)
  // The same in words, for a screen reader.
  await expect(page.getByRole('list', { name: `${WF}: jobs` }).getByRole('listitem').nth(2)).toHaveText("ship, calls ./.github/workflows/ship.yml, if github.ref == 'x'. Waits for build, test.")
})

test('the view is remembered apart from other data files', async ({ page }) => {
  await show(page, WF, now)
  await view(page, 'Jobs').click()
  await show(page, 'compose.yaml', compose)
  await expect(view(page, 'Services')).toHaveAttribute('aria-pressed', 'true')
  const svg = await svgOf(page.getByRole('img', { name: 'compose.yaml drawn as services' }))
  for (const text of ['web', 'db', 'postgres', 'healthy']) expect(svg).toContain(text)

  // Plain data has no such view, and keeps its own choice.
  await show(page, 'package.json', '{"a": 1}')
  await expect(view(page, 'Tree')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: /^(Jobs|Services)$/ })).toHaveCount(0)

  await show(page, WF, now)
  await view(page, 'Tree').click()
  await show(page, 'compose.yaml', compose)
  await expect(view(page, 'Tree')).toHaveAttribute('aria-pressed', 'true')
})

test('what a version changed is marked, and Changes off draws the latest', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('gitrevenge.meaningView', 'on'))
  await show(page, WF, now, old)
  const img = page.getByRole('img', { name: `${WF} drawn as jobs` })
  const svg = await svgOf(img)
  expect(svg).toContain('lint')
  expect(svg).toContain('line-through')
  await expect(page.getByText('1 changed · 1 added · 1 removed')).toBeVisible()
  await page.getByRole('button', { name: 'Changes' }).click()
  await expect.poll(async () => (await svgOf(img)).includes('lint')).toBe(false)
})

test('the search counts and paints jobs, and the drawing zooms from the keyboard', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('gitrevenge.meaningView', 'on'))
  await show(page, WF, now)
  const img = page.getByRole('img', { name: `${WF} drawn as jobs` })
  const before = await svgOf(img)
  await page.getByRole('searchbox', { name: 'Search keys and values' }).fill('ubuntu')
  await expect(page.getByText('2 matches', { exact: true })).toBeVisible()
  await expect.poll(async () => (await svgOf(img)) === before).toBe(false)
  const width = () => img.evaluate((el) => (el as HTMLImageElement).width)
  const was = await width()
  await page.getByRole('application', { name: /as jobs/ }).focus()
  await page.keyboard.press('+')
  await expect.poll(width).toBeGreaterThan(was)
})

test('one with too many jobs says so', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('gitrevenge.meaningView', 'on'))
  await show(page, WF, `jobs:\n${Array.from({ length: 201 }, (_, i) => `  j${i}: {}\n`).join('')}`)
  await expect(page.getByRole('alert')).toContainText('Too big to draw: 201 jobs')
})
