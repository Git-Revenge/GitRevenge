import { expect, test, type Page } from '@playwright/test'
import { blankPDF, open, type Scenario } from './support'

// #1396: every zoom bar is the same stepper: −, the value, which opens a menu, and +.

const zoomOf = (page: Page) => page.getByRole('group', { name: 'Zoom' })
const step = (page: Page, name: string) => zoomOf(page).getByRole('button', { name, exact: true })
const value = (page: Page) => zoomOf(page).getByRole('button', { name: /^Zoom: / })
const pick = async (page: Page, name: RegExp) => {
  await value(page).click()
  await page.getByRole('menuitemradio', { name }).click()
}

test.describe('a PDF', () => {
  const pdf = { responses: { File: { path: 'plan.pdf', text: '', data: blankPDF(3) } } }
  const pageOf = (page: Page) => page.getByRole('group', { name: 'Page' })

  test('steps through its pages, says why it can’t, and takes a page number', async ({ page }) => {
    await open(page, 'markdownPreview', pdf)
    const bar = pageOf(page)
    await expect(bar).toContainText('of 3')
    await expect(bar.getByRole('button', { name: 'Previous page' })).toHaveAccessibleDescription('This is the first page')
    await bar.getByRole('button', { name: 'Next page' }).click()
    const number = bar.getByRole('spinbutton', { name: 'Page number' })
    await expect(number).toHaveValue('2')
    await number.fill('3')
    await expect(page.getByLabel('Page 3 of 3')).toBeVisible()
    await expect(bar.getByRole('button', { name: 'Next page' })).toHaveAccessibleDescription('This is the last page')
    // Something that isn't a page leaves the page as it was, and the box says so once left.
    await number.fill('9')
    await number.press('Tab')
    await expect(number).toHaveValue('3')
    await expect(page.getByLabel('Page 3 of 3')).toBeVisible()
  })

  test('zooms from the size it fits at, by steps and from the menu', async ({ page }) => {
    await open(page, 'markdownPreview', pdf)
    const canvas = page.getByLabel('Page 1 of 3')
    const width = () => canvas.evaluate((e) => Math.round(e.getBoundingClientRect().width))
    const fit = zoomOf(page).getByRole('button', { name: /^Fit/ })
    await expect(fit).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(width).toBeGreaterThan(400)
    const fitted = await width()
    await pick(page, /^100%/)
    await expect.poll(width).toBe(300)
    await expect(value(page)).toHaveText('100%')
    await expect(fit).toHaveAttribute('aria-pressed', 'false')
    await step(page, 'Zoom in').click()
    await expect.poll(width).toBe(375)
    await pick(page, /^400%/)
    await expect(step(page, 'Zoom in')).toHaveAccessibleDescription('Zoomed in as far as it goes')
    await fit.click()
    await expect.poll(width).toBe(fitted)
  })
})

test.describe('an image', () => {
  const svg = (w: number, h: number) => btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#888"/></svg>`)
  const side = (w: number, h: number) => ({ exists: true, text: '', size: 900, image: svg(w, h) })
  const images = (old: object, now: object): Scenario => ({
    diffTarget: { mode: 'commit', commit: 'c0ffee'.padEnd(40, '0'), file: 'chart.png' },
    responses: { FileDiff: { contents: { path: 'chart.png', kind: 'image', mime: 'image/svg+xml', old, new: now }, diff: null } },
  })
  const widthOf = (page: Page, name: string) => page.getByRole('img', { name }).evaluate((e) => Math.round(e.getBoundingClientRect().width))

  test('fits, and zooms both versions by the same amount without one covering the other', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 700 })
    await open(page, 'diff', images(side(3000, 600), side(3000, 600)))
    await expect(zoomOf(page).getByRole('button', { name: 'Fit to the view' })).toHaveAttribute('aria-pressed', 'true')
    await expect(value(page)).toHaveText(/^1\d%$/)
    await step(page, 'Zoom in').click()
    await expect(value(page)).toHaveText('25%')
    expect([await widthOf(page, 'Before version'), await widthOf(page, 'After version')]).toEqual([750, 750])
    const [before, after] = await Promise.all(['Before version', 'After version'].map((name) => page.getByRole('img', { name }).boundingBox()))
    expect(after!.x).toBeGreaterThanOrEqual(before!.x + before!.width)
    await pick(page, /^100%/)
    expect(await widthOf(page, 'After version')).toBe(3000)
    await zoomOf(page).getByRole('button', { name: 'Fit to the view' }).click()
    await expect.poll(() => widthOf(page, 'After version')).toBeLessThan(500)
  })

  test('says Fit where the two versions fit at different sizes', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 700 })
    await open(page, 'diff', images(side(3000, 600), side(200, 100)))
    await expect(value(page)).toHaveText('Fit')
    await expect(value(page)).toHaveAccessibleName('Zoom: each fitted. Choose a zoom')
    await pick(page, /^200%/)
    expect([await widthOf(page, 'Before version'), await widthOf(page, 'After version')]).toEqual([6000, 400])
  })
})

test('a map drawn from GeoJSON says how far it is zoomed', async ({ page }) => {
  const text = JSON.stringify({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[-3, 51], [-2, 52]] } })
  await open(page, 'markdownPreview', { responses: { File: { path: 'a.geojson', text } } })
  const fit = zoomOf(page).getByRole('button', { name: /^Fit/ })
  await expect(value(page)).toHaveText('100%')
  await expect(fit).toHaveAttribute('aria-pressed', 'true')
  await pick(page, /^400%/)
  await expect(value(page)).toHaveText('400%')
  await expect(fit).toHaveAttribute('aria-pressed', 'false')
  await fit.click()
  await expect(value(page)).toHaveText('100%')
  await expect(fit).toHaveAttribute('aria-pressed', 'true')
})
