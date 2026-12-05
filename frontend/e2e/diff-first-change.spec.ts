// #1172: a diff opens at its first change, the one F7 goes to, not at line 1. The split view
// shows the whole file, so the change can be far down.
import { expect, test, type Page } from '@playwright/test'
import { calls, open, type Scenario } from './support'

// 300 lines, changed at lines 241 and 281, so the first change is well below the first screen.
const oldLines = Array.from({ length: 300 }, (_, i) => `// tide table ${i + 1}`)
const newLines = oldLines.map((l, i) => (i === 240 || i === 280 ? `${l}, corrected` : l))
const text = (lines: string[]) => lines.map((l) => l + '\n').join('')
const side = (lines: string[]) => ({ exists: true, text: text(lines), size: text(lines).length })
const contents = { path: 'internal/tides/table.go', kind: 'text', old: side(oldLines), new: side(newLines) }
const block = (line: number) => ({ oldStart: line, oldEnd: line + 1, newStart: line, newEnd: line + 1 })
const lines = { blocks: [block(240), block(280)], moves: [], renames: [], algorithm: 'histogram', engine: 'lines', language: 'Go', fallback: '', unparsed: false, added: 2, removed: 2 }
const prefs = { theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: 'git', cloneDir: '', zoom: 100, forgeColors: false, diffAlgorithm: '', diffRibbon: true, diffMoves: true, diffCode: true, diffHideFormatting: false, languages: ['Go'] }

async function openDiff(page: Page, layout: 'unified' | 'split', scenario: Scenario = {}) {
  await page.addInitScript((l) => localStorage.setItem('gitrevenge.diffLayout', l), layout)
  await open(page, 'diff', { commandKeys: true, ...scenario, responses: { FileDiff: { contents, diff: lines }, Preferences: prefs, ...scenario.responses } })
}
const where = (page: Page) => page.getByRole('group', { name: 'What changed' }).locator('.where')

test('the split view opens at the first change, outlined, and F7 goes on from it', async ({ page }) => {
  await openDiff(page, 'split')
  await expect(where(page)).toHaveText('1 of 2')
  const current = page.locator('[data-side="new"] .cm-current')
  await expect(current).toHaveText('// tide table 241, corrected')
  await expect(current).toBeInViewport()
  // The old side follows the new one there.
  await expect(page.locator('[data-side="old"] .cm-current')).toBeInViewport()
  await page.keyboard.press('F7')
  await expect(where(page)).toHaveText('2 of 2')
  await expect(current).toHaveText('// tide table 281, corrected')
  await expect(current).toBeInViewport()
})

test('the unified view opens at the first change as well', async ({ page }) => {
  await openDiff(page, 'unified')
  await expect(where(page)).toHaveText('1 of 2')
  await expect(page.locator('tr.add.current')).toHaveText(/tide table 241, corrected/)
  await expect(page.locator('tr.add.current')).toBeInViewport()
})

test('it stays at the first change when the code arrives after the lines', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('gitrevenge.diffLayout', 'split'))
  // Read as code took too long: lines first, then the code from the patient read, which draws
  // the split view again.
  const slow = { ...lines, fallback: 'time' }
  const code = { ...lines, engine: 'code' }
  await open(page, 'diff', {
    commandKeys: true,
    responses: { Preferences: prefs },
    byArg: { FileDiff: { index: 6, answers: { code: { contents, diff: slow }, patient: { contents, diff: code } } } },
    delays: { FileDiff: 1000 },
  })
  await expect(page.locator('.engine.reading')).toHaveText('Reading as Go')
  await expect(page.locator('[data-side="new"] .cm-current')).toBeInViewport()
  await expect(page.locator('.engine.code')).toHaveText('Read as Go')
  await expect(page.locator('[data-side="new"] .cm-current')).toHaveText('// tide table 241, corrected')
  await expect(page.locator('[data-side="new"] .cm-current')).toBeInViewport()
})

test('a reload, as a save in the working tree makes, keeps the place', async ({ page }) => {
  await openDiff(page, 'unified', { diffTarget: { mode: 'unstaged', file: 'internal/tides/table.go' } })
  await expect(where(page)).toHaveText('1 of 2')
  await page.keyboard.press('F7')
  await expect(where(page)).toHaveText('2 of 2')
  // The save adds a third change; the place stays on the second, not back to the first.
  const more = { ...lines, blocks: [block(240), block(280), block(290)] }
  const newer = newLines.map((l, i) => (i === 290 ? `${l}, corrected` : l))
  const asked = (await calls(page, 'FileDiff')).length
  await page.evaluate(
    (r) => {
      const w = window as unknown as { __respond: (r: object) => void; __changed: (path: string) => void }
      w.__respond(r)
      w.__changed('/r')
    },
    { FileDiff: { contents: { ...contents, new: side(newer) }, diff: more } },
  )
  await expect.poll(async () => (await calls(page, 'FileDiff')).length).toBeGreaterThan(asked)
  await expect(where(page)).toHaveText('2 of 3')
})

// Another file opened in the same view goes to its own first change, not where the last one
// was scrolled to. In the split view it went to the top: the views were built for the new path
// before its text arrived, and that place was kept over the first change.
const others = {
  'another file': { mode: 'commit', commit: 'c0ffee'.padEnd(40, '0'), file: 'internal/tides/table.go' },
  // The harness opens internal/tides/forecast.go first.
  'the same file in another commit': { mode: 'commit', commit: 'beef'.padEnd(40, '0'), file: 'internal/tides/forecast.go' },
}
const layouts = { split: {}, 'split without the ribbon': { diffRibbon: false }, unified: {} }
for (const [what, other] of Object.entries(others)) {
  for (const [name, change] of Object.entries(layouts)) {
    test(`${what} opens at its own first change (${name})`, async ({ page }) => {
      const layout = name === 'unified' ? 'unified' : 'split'
      await openDiff(page, layout, { responses: { FileDiff: { contents, diff: lines }, Preferences: { ...prefs, ...change } } })
      await expect(where(page)).toHaveText('1 of 2')
      // Without the ribbon, the split view is CodeMirror's MergeView, the new side its b.
      const current = layout === 'split' ? page.locator('[data-side="new"] .cm-current, .cm-merge-b .cm-current') : page.locator('tr.add.current')
      await expect(current).toBeInViewport()

      // Changed higher up, at line 151: below the first screen, and above where the last one
      // was scrolled to.
      const earlier = oldLines.map((l, i) => (i === 150 ? `${l}, corrected` : l))
      await page.evaluate(
        ([r, t]) => {
          const w = window as unknown as { __respond: (r: object) => void; __target: (t: object) => void }
          w.__respond(r)
          w.__target(t)
        },
        [{ FileDiff: { contents: { ...contents, path: other.file, new: side(earlier) }, diff: { ...lines, blocks: [block(150)], added: 1, removed: 1 } } }, other] as const,
      )
      await expect(where(page)).toHaveText('1 of 1')
      await expect(current).toHaveText(/tide table 151, corrected/)
      await expect(current).toBeInViewport()
    })
  }
}
