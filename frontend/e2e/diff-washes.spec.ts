import { expect, test, type Locator, type Page } from '@playwright/test'
import { open } from './support'

// #1130: an added or removed line is washed lightly, and a changed word in it is found by its
// underline as well as a light wash, so code stays readable on them. A token that moved within
// its change keeps its move tone.

const oldLines = ['const limit = Number(env.WIND ?? 25)', 'call(a, b)']
const newLines = ['const limit = Number(env.WIND ?? 30)', 'call(b, a)']
const text = (lines: string[]) => lines.map((l) => l + '\n').join('')
const side = (l: string[]) => ({ exists: true, text: text(l), size: text(l).length })
const contents = { path: 'src/limit.ts', kind: 'text', old: side(oldLines), new: side(newLines) }
const span = (line: number, from: number, to: number, kind?: string) => ({ line, from, to, ...(kind ? { kind } : {}) })
const diff = {
  blocks: [{ oldStart: 0, oldEnd: 2, newStart: 0, newEnd: 2, old: [span(0, 33, 35), span(1, 5, 6, 'move')], new: [span(0, 33, 35), span(1, 8, 9, 'move')] }],
  moves: [],
  renames: [],
  algorithm: 'histogram',
  engine: 'code',
  language: 'TypeScript',
  fallback: '',
  unparsed: false,
  added: 2,
  removed: 2,
}
const prefs = { theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: 'git', cloneDir: '', zoom: 100, diffAlgorithm: '', diffRibbon: true, diffMoves: true, diffCode: true, diffHideFormatting: false, languages: ['TypeScript'] }

async function openDiff(page: Page, layout: 'unified' | 'split') {
  await page.addInitScript((l) => localStorage.setItem('gitrevenge.diffLayout', l), layout)
  await open(page, 'diff', { diffTarget: { mode: 'commit', commit: 'c0ffee'.padEnd(40, '0'), file: 'src/limit.ts' }, responses: { Preferences: prefs }, byArg: { FileDiff: { index: 6, answers: { code: { contents, diff }, lines: { contents, diff } } } } })
}

const style = (l: Locator) => l.first().evaluate((el) => ({ decoration: getComputedStyle(el).textDecorationLine, colour: getComputedStyle(el).textDecorationColor, background: getComputedStyle(el).backgroundColor }))
const outlineOf = (l: Locator) => l.evaluate((el) => ({ style: getComputedStyle(el).outlineStyle, width: getComputedStyle(el).outlineWidth }))
const rowBackground = (l: Locator) => l.first().evaluate((el) => getComputedStyle(el).backgroundColor)
/** The alpha of an rgba() or color(srgb …/ a) colour, as color-mix leaves it. */
const alpha = (c: string) => Number(/\/\s*([\d.]+)\)|rgba\([^)]*,\s*([\d.]+)\)/.exec(c)?.slice(1).find(Boolean) ?? 1)

test('the unified diff washes lines lightly and underlines changed words', async ({ page }) => {
  await openDiff(page, 'unified')
  const removed = page.locator('tr.del .chg', { hasText: '25' })
  const added = page.locator('tr.add .chg', { hasText: '30' })
  await expect(added).toBeVisible()
  const a = await style(added)
  const r = await style(removed)
  expect(a.decoration).toBe('underline')
  expect(r.decoration).toBe('underline')
  expect(alpha(a.background)).toBeCloseTo(0.14, 2)
  expect(alpha(await rowBackground(page.locator('tr.add').first()))).toBeCloseTo(0.08, 2)
  // A token that moved within its change keeps its move tone, with no added or removed underline:
  // a light wash, found by its solid outline (#1137).
  const movedToken = page.locator('tr.add .chg.move').first()
  const moved = await style(movedToken)
  expect(moved.decoration).toBe('none')
  expect(alpha(moved.background)).toBeCloseTo(0.14, 2)
  expect(await outlineOf(movedToken)).toEqual({ style: 'solid', width: '1px' })
})

test('the split diff underlines changed words too', async ({ page }) => {
  await openDiff(page, 'split')
  const added = page.locator('.cm-word-add', { hasText: '30' })
  await expect(added).toBeVisible()
  expect((await style(added)).decoration).toBe('underline')
  expect((await style(page.locator('.cm-word-del', { hasText: '25' }))).decoration).toBe('underline')
  const moved = page.locator('.cm-word-move').first()
  expect(alpha((await style(moved)).background)).toBeCloseTo(0.14, 2)
  expect(await outlineOf(moved)).toEqual({ style: 'solid', width: '1px' })
})
