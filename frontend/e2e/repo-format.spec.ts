import { expect, test, type Page } from '@playwright/test'
import { calls, open } from './support'

// The footer's repository format (#1296): git 2, git 3, or the parts of a mix, with the
// details a click away.

const button = (page: Page) => page.getByRole('button', { name: /^Repository format/ })
const panel = (page: Page) => page.getByRole('dialog', { name: 'Repository format' })

test.describe('repository format, in the footer', () => {
  test('names a git 2 repository and opens its details', async ({ page }) => {
    await open(page, 'repoFormat', { responses: { RepoFormats: { objects: 'sha1', refs: 'files' } } })
    await expect(button(page)).toHaveAccessibleName('Repository format: git 2')
    expect(await calls(page, 'RepoFormats')).toEqual([['/r']])
    await expect(panel(page)).toHaveCount(0)

    await button(page).click()
    await expect(panel(page)).toContainText('This repo uses the git 2 format')
    await expect(panel(page)).toContainText('sha1')
    await expect(panel(page)).toContainText('files')
    await expect(panel(page)).toContainText('Commit ids are 40 characters.')
    await expect(button(page)).toHaveAttribute('aria-expanded', 'true')

    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
    await expect(button(page)).toBeFocused()
  })

  test('names a git 3 repository', async ({ page }) => {
    await open(page, 'repoFormat', { responses: { RepoFormats: { objects: 'sha256', refs: 'reftable' } } })
    await expect(button(page)).toHaveAccessibleName('Repository format: git 3')
    await button(page).click()
    await expect(panel(page)).toContainText('This repo uses the git 3 format')
    await expect(panel(page)).toContainText('Commit ids are 64 characters.')
    // A click elsewhere closes it.
    await page.mouse.click(5, 5)
    await expect(panel(page)).toHaveCount(0)
  })

  test('names the parts of a mix', async ({ page }) => {
    await open(page, 'repoFormat', { responses: { RepoFormats: { objects: 'sha1', refs: 'reftable' } } })
    await expect(button(page)).toHaveAccessibleName('Repository format: sha1 · reftable')
    await button(page).click()
    await expect(panel(page)).toContainText('This repo mixes the git 2 and git 3 formats')
  })
})
