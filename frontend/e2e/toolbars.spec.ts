import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { open } from './support'

// #1397: everything called a toolbar is one tab stop, with ← → between its controls and Home
// and End to the ends, as the role promises.

/** The names of the controls Tab would stop at in a toolbar. */
const stops = (page: Page, bar: string) =>
  page.getByRole('toolbar', { name: bar }).evaluate((e) => [...e.querySelectorAll<HTMLElement>('button, input')].filter((c) => !(c as HTMLButtonElement).disabled && c.tabIndex === 0).map((c) => c.getAttribute('aria-label') ?? c.textContent!.trim()))

test.describe('the repository’s toolbar', () => {
  const bar = 'Repository actions'

  test('is one tab stop, and the arrow keys pass over what is disabled', async ({ page }) => {
    await open(page, 'repoView', {})
    // Nothing to undo or redo, so Fetch is first.
    await expect.poll(() => stops(page, bar)).toEqual(['Fetch'])
    const button = (name: string) => page.getByRole('toolbar', { name: bar }).getByRole('button', { name, exact: true })
    await button('Fetch').focus()
    await page.keyboard.press('ArrowRight')
    await expect(button('Pull')).toBeFocused()
    expect(await stops(page, bar)).toEqual(['Pull'])
    await page.keyboard.press('End')
    await expect(button('Push options')).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(button('Fetch')).toBeFocused()
    await page.keyboard.press('End')
    await page.keyboard.press('Home')
    await expect(button('Fetch')).toBeFocused()
  })

  test('gives focus back to the button whose work is done', async ({ page }) => {
    await open(page, 'repoView', { delays: { Fetch: 400 } })
    const fetch = page.getByRole('toolbar', { name: bar }).getByRole('button', { name: 'Fetch', exact: true })
    await expect(fetch).toBeEnabled()
    await page.keyboard.press('Tab')
    await fetch.focus()
    await page.keyboard.press('Enter')
    await expect(fetch).toBeDisabled()
    await expect.poll(() => stops(page, bar)).toEqual(['Cancel'])
    await expect(fetch).toBeEnabled()
    await expect(fetch).toBeFocused()
    expect(await stops(page, bar)).toEqual(['Fetch'])
  })
})

test('the bar for selected files is one tab stop, as its buttons come and go', async ({ page }) => {
  const file = (path: string) => ({ path, index: '.', workTree: 'M', untracked: false, conflicted: false })
  await open(page, 'workingTree', { responses: { WorkingTree: { status: { files: [file('a.txt'), file('b.txt')] }, identity: { name: 'A', email: 'a@b.example' }, signing: { enabled: false } } } })
  await page.getByRole('checkbox', { name: 'Select a.txt, unstaged' }).click()
  await expect.poll(() => stops(page, 'Selected files')).toEqual(['Stage'])
  const bar = page.getByRole('toolbar', { name: 'Selected files' })
  await bar.getByRole('button', { name: 'Stage' }).focus()
  await page.keyboard.press('ArrowLeft')
  await expect(bar.getByRole('button', { name: 'Clear the selection' })).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(bar.getByRole('button', { name: 'Discard…' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect.poll(() => stops(page, 'Selected files')).toEqual(['Yes'])
})

/** A PDF of blank pages, as base64. */
function blankPDF(pages: number) {
  const kids = Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(' ')
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${pages} /Kids [${kids}] >>`, ...Array(pages).fill('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] >>')]
  let out = '%PDF-1.4\n'
  const at = objects.map((o, i) => {
    const start = out.length
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
    return start
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return btoa(out)
}

test('a PDF’s bar is one tab stop, and the arrow keys go through its page number', async ({ page }) => {
  await open(page, 'markdownPreview', { responses: { File: { path: 'plan.pdf', text: '', data: blankPDF(3) } } })
  const bar = page.getByRole('toolbar', { name: 'PDF pages and zoom' })
  await expect.poll(() => stops(page, 'PDF pages and zoom')).toEqual(['Previous page'])
  await bar.getByRole('button', { name: 'Previous page' }).focus()
  await page.keyboard.press('ArrowRight')
  const number = bar.getByRole('spinbutton', { name: 'Page number' })
  await expect(number).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(number).toHaveValue('2')
  await page.keyboard.press('ArrowRight')
  const next = bar.getByRole('button', { name: 'Next page' })
  await expect(next).toBeFocused()
  // The last page dims Next without taking the focus off it.
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(number).toHaveValue('3')
  await expect(next).toHaveAttribute('aria-disabled', 'true')
  await expect(next).toBeFocused()
})
