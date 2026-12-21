import { expect, test } from '@playwright/test'
import { calls, events, open } from './support'

// #1342: a failed call is rejected with an Error since Wails 3, and the dialog showed it with
// JavaScript's prefix in front, "RuntimeError: …".
const refused = "Couldn't write .gitignore: it's read-only."
const responses = { PreviewIgnore: { hidden: ['notes/todo.txt'], tracked: [] }, IgnoreFileNames: { global: '' } }
const added = { pattern: '/notes/todo.txt' }

test.describe('ignore dialog', () => {
  test('says why the rule could not be added, in the backend’s words alone', async ({ page }) => {
    await open(page, 'ignoreDialog', { responses, failures: { AddIgnore: refused } })
    await page.getByRole('button', { name: 'Ignore 1 file' }).click()
    await expect(page.getByRole('alert')).toHaveText(refused)
    // It stays open, to try again or write the rule somewhere else.
    expect(await events(page, 'done')).toEqual([])
    expect(await events(page, 'close')).toEqual([])
  })

  test('adds the rule and closes', async ({ page }) => {
    await open(page, 'ignoreDialog', { responses: { ...responses, AddIgnore: added } })
    await page.getByRole('button', { name: 'Ignore 1 file' }).click()
    await expect.poll(() => events(page, 'close')).toHaveLength(1)
    expect(await events(page, 'done')).toEqual([[added, { scope: 'root' }]])
    expect(await calls(page, 'AddIgnore')).toEqual([['/r', { scope: 'root' }, '/notes/todo.txt', []]])
    await expect(page.getByRole('alert')).toHaveCount(0)
  })
})
