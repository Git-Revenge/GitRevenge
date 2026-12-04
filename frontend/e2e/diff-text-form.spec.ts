import { expect, test, type Page } from '@playwright/test'
import { open } from './support'

// #1239: the diff's header says how a file is stored, its line endings and its encoding, when
// they're worth a word; and a change to the line endings alone is one line, not a diff of every
// line. The backend is stubbed: these check what the view says for what FileDiff answers.

type Side = { text: string; exists?: boolean; eol?: string; charset?: string }
const side = ({ text, exists = true, ...rest }: Side) => ({ text, exists, size: text.length, ...rest })
/** Every line of a two-line file changed. */
const everyLine = { blocks: [{ oldStart: 0, oldEnd: 2, newStart: 0, newEnd: 2 }], moves: [], algorithm: 'myers', added: 2, removed: 2 }
const oneAdded = { blocks: [{ oldStart: 1, oldEnd: 1, newStart: 1, newEnd: 2 }], moves: [], algorithm: 'myers', added: 1, removed: 0 }

/** The unstaged diff of a.txt, as FileDiff answers it. */
const unstaged = (page: Page, contents: object, diff: object | null = oneAdded) =>
  open(page, 'closingDiff', { responses: { FileDiff: { contents: { kind: 'text', encoding: '', ...contents }, diff } } })
const chips = (page: Page) => page.locator('.form-chip')

test('a file saved with CRLF, and nothing else changed, says so in one line', async ({ page }) => {
  await unstaged(page, { old: side({ text: 'one\ntwo\n', eol: 'lf' }), new: side({ text: 'one\r\ntwo\r\n', eol: 'crlf' }), onlyEndings: true }, everyLine)
  await expect(chips(page)).toHaveText(['LF → CRLF'])
  await expect(chips(page).first()).toHaveAttribute('title', 'The lines end in LF as git checks it out, and in CRLF in the file.')
  const notice = page.getByRole('status').filter({ hasText: 'Only the line endings changed' })
  await expect(notice).toContainText('Only the line endings changed: LF to CRLF.')
  await expect(notice).toContainText('The text is the same.')
  // No diff of every line, and nothing to step through.
  await expect(page.getByRole('group', { name: 'What changed' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Stage hunk' })).toHaveCount(0)

  await notice.getByRole('button', { name: 'Show every line' }).click()
  await expect(notice).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'What changed' })).toContainText('2 lines added')
  await expect(page.getByRole('button', { name: 'Stage hunk' }).first()).toBeVisible()
})

test('endings that changed along with the text are named, and the diff shows', async ({ page }) => {
  await unstaged(page, { old: side({ text: 'one\ntwo\n', eol: 'lf' }), new: side({ text: 'one\r\nTWO\r\n', eol: 'crlf' }) }, everyLine)
  await expect(chips(page)).toHaveText(['LF → CRLF'])
  await expect(page.getByText('Only the line endings changed')).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'What changed' })).toBeVisible()
})

test('a mix of line endings is named', async ({ page }) => {
  await unstaged(page, { old: side({ text: 'one\r\ntwo\n', eol: 'mixed' }), new: side({ text: 'one\r\ntwo\nthree\n', eol: 'mixed' }) })
  await expect(chips(page)).toHaveText(['Mixed line endings'])
})

test('an encoding that isn’t plain UTF-8 is named, and a change of it', async ({ page }) => {
  // The mark reads as a character at the start of line 1, which is all that changed.
  const firstLine = { blocks: [{ oldStart: 0, oldEnd: 1, newStart: 0, newEnd: 1 }], moves: [], algorithm: 'myers', added: 1, removed: 1 }
  await unstaged(page, { old: side({ text: 'one\n', eol: 'lf' }), new: side({ text: '﻿one\n', eol: 'lf', charset: 'utf-8-bom' }) }, firstLine)
  await expect(chips(page)).toHaveText(['UTF-8 → UTF-8 with BOM'])
  await expect(chips(page).first()).toHaveAttribute('title', /^UTF-8 as git checks it out, and UTF-8 with BOM in the file\. UTF-8 that starts with a byte-order mark/)
})

test('a file that isn’t UTF-8 is named in the header, as well as shown as Windows-1252', async ({ page }) => {
  await unstaged(page, { old: side({ text: 'café\n', eol: 'lf', charset: 'not-utf-8' }), new: side({ text: 'café\ndéjà\n', eol: 'lf', charset: 'not-utf-8' }), encoding: 'windows-1252' })
  await expect(chips(page)).toHaveText(['Not UTF-8'])
  await expect(page.getByRole('status').filter({ hasText: 'Windows-1252' })).toHaveText('Shown as Windows-1252: the file isn’t UTF-8.')
})

test('a UTF-16 file says it’s text that git compares as binary', async ({ page }) => {
  const bin = (size: number) => ({ text: '', exists: true, size, charset: 'utf-16le' })
  await open(page, 'closingDiff', { responses: { FileDiff: { contents: { kind: 'binary', encoding: '', old: bin(8), new: bin(12) }, diff: null } } })
  await expect(chips(page)).toHaveText(['UTF-16 LE'])
  await expect(chips(page).first()).toHaveAttribute('title', /working-tree-encoding/)
  await expect(page.getByText('Text in UTF-16, which git compares as binary. Sizes: 8 → 12 bytes.')).toBeVisible()
})

test('a renormalized file, the same as checked out, says the change is in what git stores', async ({ page }) => {
  const same = 'one\r\ntwo\r\n'
  await open(page, 'diff', {
    diffTarget: { mode: 'commit', file: 'a.txt', commit: 'c0ffee'.padEnd(40, '0') },
    responses: {
      FileDiff: { contents: { kind: 'text', encoding: '', old: side({ text: same, eol: 'crlf' }), new: side({ text: same, eol: 'lf' }), onlyEndings: true, storedEndings: true }, diff: { blocks: [], moves: [], algorithm: 'myers', added: 0, removed: 0 } },
    },
  })
  await expect(chips(page)).toHaveText(['CRLF → LF'])
  await expect(chips(page).first()).toHaveAttribute('title', 'The lines end in CRLF before, and in LF after.')
  const notice = page.getByRole('status').filter({ hasText: 'Only the line endings changed' })
  await expect(notice).toContainText('Only the line endings changed: CRLF to LF.')
  await expect(notice).toContainText('That’s in what git stores.')
  // There are no lines to show: checked out, the two are the same.
  await expect(notice.getByRole('button', { name: 'Show every line' })).toHaveCount(0)
})

test('a plain UTF-8 file whose endings didn’t change says nothing new', async ({ page }) => {
  await unstaged(page, { old: side({ text: 'one\r\n', eol: 'crlf' }), new: side({ text: 'one\r\ntwo\r\n', eol: 'crlf' }) })
  await expect(page.getByRole('button', { name: 'Stage hunk' })).toBeVisible()
  await expect(chips(page)).toHaveCount(0)
  await expect(page.getByText('line endings')).toHaveCount(0)
})
