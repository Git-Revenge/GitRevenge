import { expect, test, type Locator, type Page } from '@playwright/test'
import { open } from './support'

// #1129: our own highlighter gives a call, a definition, a property and a plain variable their
// own colours, in every view of a file's contents, where lezer's classHighlighter gave the first
// three the text colour. Ink Parchment on the code ground: function plum, property soft ink,
// variable the text colour, punctuation muted, escapes inkwell's cyan. Always dark, so it's Ink
// Parchment in the light window too (#1131); code-colours.spec.ts covers Ink Paper.

const oldLines = ['export function alerts(rows: Reading[]) {', '  const limit = 25', '  return rows.filter((r) => r.wind >= limit)', '}']
const newLines = ['export function alerts(rows: Reading[]) {', '  const limit = 30', '  return rows.filter((r) => r.wind >= limit).map((r) => `${r.text}\\n`)', '}']
const text = (lines: string[]) => lines.map((l) => l + '\n').join('')
const side = (l: string[]) => ({ exists: true, text: text(l), size: text(l).length })
const contents = { path: 'src/alerts.ts', kind: 'text', old: side(oldLines), new: side(newLines) }
const diff = { blocks: [{ oldStart: 1, oldEnd: 3, newStart: 1, newEnd: 3 }], moves: [], renames: [], algorithm: 'histogram', engine: 'lines', language: '', fallback: '', unparsed: false, added: 2, removed: 2 }
const prefs = { theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: 'git', cloneDir: '', zoom: 100, diffAlgorithm: '', diffRibbon: true, diffMoves: true, diffCode: false, diffHideFormatting: false, languages: [], codeTheme: '', codeGround: 'dark' }

const INK = { function: 'rgb(191, 145, 195)', property: 'rgb(221, 209, 187)', variable: 'rgb(244, 236, 221)', punctuation: 'rgb(200, 184, 154)', escape: 'rgb(142, 199, 185)', keyword: 'rgb(248, 115, 168)' }

async function openDiff(page: Page, layout: 'unified' | 'split' | 'file') {
  await page.addInitScript((l) => localStorage.setItem('gitrevenge.diffLayout', l), layout)
  await open(page, 'diff', { diffTarget: { mode: 'commit', commit: 'c0ffee'.padEnd(40, '0'), file: 'src/alerts.ts' }, responses: { Preferences: prefs }, byArg: { FileDiff: { index: 6, answers: { code: { contents, diff }, lines: { contents, diff } } } } })
}

const colour = (l: Locator) => l.first().evaluate((el) => getComputedStyle(el).color)

/** The roles in a view: a call, a property, a variable, punctuation and an escape, each in its colour. */
async function rolesIn(scope: Locator) {
  await expect(scope.locator('.tok-function', { hasText: 'filter' }).first()).toBeVisible()
  expect(await colour(scope.locator('.tok-function', { hasText: 'filter' }))).toBe(INK.function)
  expect(await colour(scope.locator('.tok-property', { hasText: 'wind' }))).toBe(INK.property)
  expect(await colour(scope.locator('.tok-variable', { hasText: 'limit' }))).toBe(INK.variable)
  expect(await colour(scope.locator('.tok-punctuation', { hasText: '.' }))).toBe(INK.punctuation)
  expect(await colour(scope.locator('.tok-escape', { hasText: '\\n' }))).toBe(INK.escape)
}

test('the unified diff gives each role its colour', async ({ page }) => {
  await openDiff(page, 'unified')
  await rolesIn(page.locator('.body.code-ground'))
})

test('the split diff does too, on both sides', async ({ page }) => {
  await openDiff(page, 'split')
  await rolesIn(page.locator('.body.code-ground'))
})

test('the file view does too', async ({ page }) => {
  await openDiff(page, 'file')
  await rolesIn(page.locator('.body.code-ground'))
})

test('the conflict tool names the function it defines', async ({ page }) => {
  const lines = (...l: string[]) => l.join('\n') + '\n'
  const version = (n: string) => lines('package tides', '', 'func Forecast(g *Gauge) int {', `\treturn g.Step(${n})`, '}')
  const merged = lines('package tides', '', 'func Forecast(g *Gauge) int {', '<<<<<<< ours', '\treturn g.Step(2)', '=======', '\treturn g.Step(3)', '>>>>>>> theirs', '}')
  const s = (t: string) => ({ exists: true, text: t, size: t.length })
  const file = { path: 'internal/tides/forecast.go', base: s(version('1')), ours: s(version('2')), theirs: s(version('3')), merged: s(merged), binary: false, diff3: merged }
  const state = { operation: 'merge', step: 0, total: 0, actions: ['continue', 'abort'], conflicts: ['internal/tides/forecast.go'], ours: 'main', theirs: 'feature', commit: 'c'.repeat(40), subject: 'Step', origHead: 'd'.repeat(40), written: [] }
  await open(page, 'conflictView', {
    diffFile: 'internal/tides/forecast.go',
    // The conflict scene doesn't read the settings: its ground is held dark as they would hold it.
    codeGround: 'dark',
    responses: { ConflictFile: file, RepoState: state, ConflictContext: { mergeTool: '', clean: [] }, ConflictOrigin: { commit: '', author: '', subject: '' }, ConflictSuggestions: { language: 'Go', fallback: '', suggestions: [], driver: '', driverCommand: '' } },
  })
  const editor = page.locator('.editor')
  await expect(editor.locator('.tok-function', { hasText: 'Forecast' })).toBeVisible()
  expect(await colour(editor.locator('.tok-function', { hasText: 'Forecast' }))).toBe(INK.function)
  expect(await colour(editor.locator('.tok-keyword', { hasText: 'func' }))).toBe(INK.keyword)
  expect(await colour(editor.locator('.tok-type', { hasText: 'Gauge' }))).not.toBe(INK.variable)
})
