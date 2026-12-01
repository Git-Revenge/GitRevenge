import { expect, test, type Page } from '@playwright/test'
import { branch, calls, events, open, pickView, tag } from './support'

// #651: an experimental view of the graph with time running across.
test.describe('the Horizontal view', () => {
  const id = (i: number) => String(i).padStart(40, '0')
  const DAY = 24 * 60 * 60
  // Noon three days running, six commits a day, so the days don't depend on the time zone.
  const noon = Math.floor(new Date(2026, 10, 11, 12).getTime() / 1000)
  const rows = Array.from({ length: 120 }, (_, i) => ({
    index: i,
    col: 0,
    color: 0,
    up: i ? [{ from: 0, to: 0, color: 0 }] : [],
    down: [{ from: 0, to: 0, color: 0 }],
    width: 1,
    id: id(i),
    parents: 1,
    author: 'Ris Adams',
    authorTime: noon - Math.floor(i / 6) * DAY - (i % 6) * 600,
    subject: `Commit number ${i}`,
  }))
  const graphRefs = { [id(0)]: [branch('main', { head: true, branchKind: 'trunk' })], [id(4)]: [tag('v1.0')] }
  const scenario = (views: object = { view: '', experimental: ['horizontal'] }) => ({
    graphData: rows,
    graphRefs,
    responses: { CommitSignatures: [], Refs: [branch('main', { head: true, branchKind: 'trunk' })], RepoPreferences: { hideKinds: [] }, GraphViews: views, HeadCommit: { branch: 'main', commit: id(0) } },
  })
  const view = (page: Page) => page.getByRole('listbox', { name: 'Commit history, newest first' })
  const commit = (page: Page, i: number) => page.getByRole('option', { name: new RegExp(`^Commit number ${i},`) })
  const lastSelected = async (page: Page) => ((await events(page, 'select')).at(-1)?.[0] as { index: number } | undefined)?.index

  test('is not in the menu until it is switched on', async ({ page }) => {
    await open(page, 'graph', scenario({ view: '', experimental: [] }))
    await page.getByRole('button', { name: /^Graph view/ }).click()
    await expect(page.getByRole('menuitemradio')).toHaveText(['Timeline', 'Compact'])
  })

  test('sits under an experimental heading in the menu, and choosing it shows and saves it', async ({ page }) => {
    await open(page, 'graph', scenario())
    await expect(view(page)).toHaveCount(0)
    await page.getByRole('button', { name: /^Graph view/ }).click()
    await expect(page.getByRole('menu')).toContainText('experimental')
    await page.getByRole('menuitemradio', { name: 'Horizontal, experimental' }).click()
    await expect(view(page)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Graph view: Horizontal' })).toBeVisible()
    expect(await calls(page, 'SetGraphView')).toEqual([['horizontal']])
    // The rows underneath take no input while they're covered.
    await expect(page.locator('.viewport')).toHaveAttribute('inert', '')
  })

  test('opens in it when it was the saved view', async ({ page }) => {
    await open(page, 'graph', scenario({ view: 'horizontal', experimental: ['horizontal'] }))
    await expect(view(page)).toBeVisible()
    await expect(commit(page, 0)).toBeVisible()
  })

  test('names the day across the top, with how many commits it has', async ({ page }) => {
    await open(page, 'graph', scenario({ view: 'horizontal', experimental: ['horizontal'] }))
    const day = page.locator('.day').first()
    await expect(day).toContainText('Nov 11')
    await expect(day).toContainText('6 commits')
  })

  // #657: a one-commit day is one column wide, and cut its name part way.
  test('a day too narrow for its name says just the day, whole', async ({ page }) => {
    const daily = rows.map((r, i) => ({ ...r, authorTime: noon - i * DAY }))
    await open(page, 'graph', { ...scenario({ view: 'horizontal', experimental: ['horizontal'] }), graphData: daily })
    await expect(commit(page, 0)).toBeVisible()
    const names = await page.locator('.day .meta').allInnerTexts()
    expect(names.length).toBeGreaterThan(5)
    for (const name of names) expect(name).toMatch(/^\d{1,2}$/)
    // The whole name is still there to point at.
    await expect(page.locator('.day').nth(1)).toHaveAttribute('title', /Nov 10/)
    // And a line marks where each day ends.
    expect(await page.locator('.daycut').count()).toBeGreaterThan(5)
  })

  // #657: in a narrow panel the strip dropped the subject and kept who and when.
  test('a narrow panel keeps the selected commit’s subject under the lanes', async ({ page }) => {
    await page.setViewportSize({ width: 300, height: 600 })
    await open(page, 'graph', scenario({ view: 'horizontal', experimental: ['horizontal'] }))
    await commit(page, 1).click({ position: { x: 20, y: 300 } })
    const subject = (await page.locator('.detail .what').boundingBox())!
    expect(subject.width).toBeGreaterThan(120)
  })

  // #659: the pinned column names each lane; tags have a row of their own.
  test('names the lane in the pinned column, and puts a tag in the row over its commit', async ({ page }) => {
    await open(page, 'graph', scenario({ view: 'horizontal', experimental: ['horizontal'] }))
    const names = page.getByRole('list', { name: 'Branches, by lane' })
    await expect(names.getByRole('listitem')).toHaveCount(1)
    await expect(names.getByRole('listitem').first()).toContainText('main')
    await expect(names).toContainText('you’re here')
    // main is said once, by the column: not again over its commit.
    await expect(page.locator('.mark')).toHaveCount(1)
    await expect(page.locator('.mark')).toContainText('v1.0')
    const mark = (await page.locator('.mark').boundingBox())!
    const column = (await commit(page, 4).boundingBox())!
    expect(mark.x).toBeGreaterThanOrEqual(column.x)
    expect(mark.x).toBeLessThan(column.x + column.width)
  })

  // #671: a lane a merge opened is named by what was merged, where it was a row of dashes.
  test('names a merged lane by what its merge says it brought in', async ({ page }) => {
    const merged = rows.map((r, i) => {
      const side = { from: 1, to: 1, color: 5 }
      if (i === 0) return { ...r, parents: 2, subject: "Merge tag 'drivers-v7.4' of git://example.org/linux", width: 2, down: [...r.down, { from: 0, to: 1, color: 5 }] }
      if (i < 4) return { ...r, width: 2, up: [...r.up, side], down: [...r.down, side] }
      return r
    })
    await open(page, 'graph', { ...scenario({ view: 'horizontal', experimental: ['horizontal'] }), graphData: merged })
    const names = page.getByRole('list', { name: 'Branches, by lane' })
    await expect(names.getByRole('listitem')).toHaveCount(2)
    await expect(names.getByRole('listitem').nth(1)).toContainText('drivers-v7.4')
    await expect(names.locator('.merged')).toHaveAttribute('title', /Merge tag 'drivers-v7\.4'/)
  })

  test('keeps the lane’s name pinned when its tip has scrolled away', async ({ page }) => {
    await open(page, 'graph', scenario({ view: 'horizontal', experimental: ['horizontal'] }))
    const names = page.getByRole('list', { name: 'Branches, by lane' })
    await expect(names).toContainText('main')
    await view(page).hover({ position: { x: 300, y: 300 } })
    await page.mouse.wheel(0, 1760)
    await expect(commit(page, 0)).not.toBeInViewport()
    await expect(names.getByRole('listitem').first()).toContainText('main')
    const box = (await names.boundingBox())!
    expect(box.x).toBeLessThan(5)
  })

  test('names a second lane, and scrolls the lanes when there are more than fit', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 420 })
    // Twelve lanes side by side for the first rows: a tip on each, all joining main at row 12.
    const wide = rows.map((r, i) => {
      if (i >= 12) return { ...r, width: 1 }
      const pass = Array.from({ length: i }, (_, k) => ({ from: k + 1, to: k + 1, color: k + 1 }))
      const keep = [{ from: 0, to: 0, color: 0 }, ...pass]
      const own = i === 0 ? [] : [{ from: i, to: i, color: i }]
      return i === 0 ? { ...r, width: 12 } : { ...r, col: i, color: i, width: 12, up: keep, down: [...keep, ...own] }
    })
    const refs = { ...graphRefs, [id(3)]: [branch('topic-three')], [id(11)]: [branch('topic-eleven')] }
    await open(page, 'graph', { ...scenario({ view: 'horizontal', experimental: ['horizontal'] }), graphData: wide, graphRefs: refs })
    const names = page.getByRole('list', { name: 'Branches, by lane' })
    await expect(names).toContainText('topic-three')
    // The lanes run past the bottom: the column says so, and the wheel over it brings them up.
    await expect(names).toContainText('more below')
    await expect(names.getByText('topic-eleven')).not.toBeInViewport()
    await names.hover()
    await page.mouse.wheel(0, 400)
    await expect(names.getByText('topic-eleven')).toBeInViewport()
    await expect(names).toContainText('more above')
  })

  // #1200: a lane broke off into stubs in every column without its commit, because the lanes
  // passing by come packed apart from a row's own lines.
  test('draws a lane straight through the columns of other lanes’ commits', async ({ page }) => {
    const seg = (from: number, to: number, color: number) => ({ from, to, color })
    // A branch on lane 1 from row 0 to row 4, joining main there, with main's commits between.
    const branchy = rows.map((r, i) => {
      if (i === 0) return { ...r, col: 1, color: 1, width: 2, up: [], down: [seg(1, 1, 1)], pass: [0, 1, 0] }
      if (i <= 3) return { ...r, width: 2, pass: [1, 1, 1] }
      if (i === 4) return { ...r, col: 1, color: 1, width: 2, up: [seg(1, 1, 1)], down: [seg(1, 0, 1)], pass: [0, 1, 0] }
      return r
    })
    await open(page, 'graph', { ...scenario({ view: 'horizontal', experimental: ['horizontal'] }), graphData: branchy })
    await expect(commit(page, 4)).toBeVisible()
    // Lane 1's lines: one leaving row 0, one through each of rows 1 to 3, and two at row 4.
    await expect(page.locator('svg.lanes path[stroke="var(--lane-1)"]')).toHaveCount(6)
  })

  // #1201: the leaning subjects overlapped on a busy history. A card names the column under the
  // pointer instead, and every commit is the same mark.
  test('names the commit under the pointer in a card, and only there', async ({ page }) => {
    await open(page, 'graph', { ...scenario({ view: 'horizontal', experimental: ['horizontal'] }), graphRefs: { ...graphRefs, [id(3)]: [branch('topic')] } })
    const card = page.locator('.plot .card')
    await expect(commit(page, 3)).toBeVisible()
    // No subject is written over the columns any more.
    await expect(page.locator('.plot')).not.toContainText('Commit number 3')
    await expect(card).toHaveCount(0)
    await commit(page, 3).hover()
    await expect(card).toContainText('Commit number 3')
    await expect(card).toContainText('Ris Adams')
    await expect(card).toContainText(id(3).slice(0, 7))
    await expect(card).toContainText('topic')
    await commit(page, 5).hover()
    await expect(card).toContainText('Commit number 5')
    // Clear of the view's edges.
    const plot = (await page.locator('.plot').boundingBox())!
    const box = (await card.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(plot.x)
    expect(box.x + box.width).toBeLessThanOrEqual(plot.x + plot.width)
    await page.mouse.move(plot.x + plot.width / 2, plot.y - 40)
    await expect(card).toHaveCount(0)
  })

  // #1202: a back-merge or a pull is a small open ring, as in the timeline.
  test('draws a back-merge as a small open ring', async ({ page }) => {
    const synced = rows.map((r, i) => (i === 2 ? { ...r, parents: 2, sync: true, subject: "Merge branch 'main' into topic" } : i === 3 ? { ...r, parents: 2 } : r))
    await open(page, 'graph', { ...scenario({ view: 'horizontal', experimental: ['horizontal'] }), graphData: synced })
    await expect(commit(page, 3)).toBeVisible()
    await expect(page.locator('svg.lanes circle.sync')).toHaveCount(1)
    // A merge that isn't one keeps its ringed dot.
    await expect(page.locator('svg.lanes circle.hole')).toHaveCount(1)
  })

  test('marks every commit the same way, with no initials on some of them', async ({ page }) => {
    await open(page, 'graph', scenario({ view: 'horizontal', experimental: ['horizontal'] }))
    await expect(commit(page, 0)).toBeVisible()
    await expect(page.locator('svg.lanes text')).toHaveCount(0)
  })

  // #660: the working tree is the leftmost column.
  test('puts the working tree before the newest commit, and a click opens it', async ({ page }) => {
    await open(page, 'graph', { ...scenario({ view: 'horizontal', experimental: ['horizontal'] }), wip: { changes: 3 } })
    const wip = page.getByRole('option', { name: '3 files changed. The working tree.' })
    await expect(wip).toBeVisible()
    const first = (await commit(page, 0).boundingBox())!
    const box = (await wip.boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(first.x + 1)
    await wip.click({ position: { x: 20, y: 300 } })
    expect(await events(page, 'wip')).toHaveLength(1)
    // A commit is still one click away, in its own column.
    await commit(page, 2).click({ position: { x: 20, y: 300 } })
    await expect(commit(page, 2)).toHaveAttribute('aria-selected', 'true')
    // Choosing a commit near the start doesn't push the working tree out of view.
    await expect(wip).toBeInViewport()
  })

  test('Left from the newest commit goes to the working tree, and says a clean tree is clean', async ({ page }) => {
    await open(page, 'graph', { ...scenario({ view: 'horizontal', experimental: ['horizontal'] }), wip: { changes: 0 } })
    await expect(page.getByRole('option', { name: 'Working tree, clean. The working tree.' })).toBeVisible()
    await commit(page, 0).click({ position: { x: 20, y: 300 } })
    await page.keyboard.press('ArrowLeft')
    expect(await events(page, 'wip')).toHaveLength(1)
  })

  test('has no working tree column when the caller gives none', async ({ page }) => {
    await open(page, 'graph', scenario({ view: 'horizontal', experimental: ['horizontal'] }))
    await expect(page.getByRole('option', { name: /The working tree\.$/ })).toHaveCount(0)
    expect((await commit(page, 0).boundingBox())!.x).toBeLessThan(200)
  })

  // #673: a folded lane's commits of a day are one column.
  test('folds a Docs lane to one column a day, which a click opens and a button closes', async ({ page }) => {
    const at = (daysAgo: number) => {
      const d = new Date()
      d.setHours(12, 0, 0, 0)
      d.setDate(d.getDate() - daysAgo)
      return Math.floor(d.getTime() / 1000)
    }
    // Newest first. The docs lane's tip (1) carries the label, so it stays a column of its own;
    // 3, 5 and 6 are the rest of today's deploys.
    const lanes = ['m', 'd', 'm', 'd', 'm', 'd', 'd', 'm', 'd', 'm', 'd', 'm', 'm', 'm']
    const graphData = lanes.map((lane, i) => ({
      index: i,
      col: lane === 'd' ? 1 : 0,
      color: lane === 'd' ? 1 : 0,
      up: i ? [{ from: 0, to: 0, color: 0, kind: 'trunk' }, { from: 1, to: 1, color: 1, kind: 'docs' }] : [],
      down: [{ from: 0, to: 0, color: 0, kind: 'trunk' }, { from: 1, to: 1, color: 1, kind: 'docs' }],
      width: 2,
      kind: lane === 'd' ? 'docs' : 'trunk',
      id: id(i),
      parents: 1,
      author: lane === 'd' ? 'pages-bot' : 'Ana Cruz',
      authorTime: (i < 8 ? at(0) : at(1)) - i * 60,
      subject: lane === 'd' ? `Deploying to gh-pages ${i}` : `Commit number ${i}`,
    }))
    const refs = [branch('main', { head: true, branchKind: 'trunk' }), branch('gh-pages', { branchKind: 'docs' })]
    const prefs = { hide: [], hideKinds: [], showKinds: [], foldableKinds: ['bot', 'docs'], kinds: [] }
    await open(page, 'graph', {
      graphData,
      graphRefs: { [id(0)]: [refs[0]], [id(1)]: [refs[1]] },
      responses: { Refs: refs, CommitSignatures: [], RepoPreferences: prefs, GraphViews: { view: 'horizontal', experimental: ['horizontal'] }, HeadCommit: { branch: 'main', commit: id(0) } },
    })
    const deploy = (i: number) => page.getByRole('option', { name: new RegExp(`^Deploying to gh-pages ${i},`) })
    const fold = page.getByRole('option', { name: /^3 Docs commits, folded/ })
    await expect(fold).toBeVisible()
    await expect(deploy(1)).toBeVisible()
    await expect(deploy(5)).toHaveCount(0)
    await expect(deploy(6)).toHaveCount(0)
    // The fold sits between commits 2 and 4, and 7 comes straight after 4.
    const x = async (name: RegExp) => (await page.getByRole('option', { name }).boundingBox())!.x
    expect((await x(/^Commit number 4,/)) - (await x(/^3 Docs commits/))).toBe(44)
    expect((await x(/^Commit number 7,/)) - (await x(/^Commit number 4,/))).toBe(44)
    // A click opens it without choosing anything: its commits take their columns.
    const before = (await events(page, 'select')).length
    await fold.click({ position: { x: 20, y: 300 } })
    await expect(deploy(5)).toBeVisible()
    await expect(deploy(6)).toBeVisible()
    expect((await events(page, 'select')).length).toBe(before)
    // And the button over its newest commit folds it again.
    await page.getByRole('button', { name: 'Fold 3 Docs commits again' }).click()
    await expect(deploy(5)).toHaveCount(0)
    await expect(fold).toBeVisible()
  })

  test('Right steps over a fold’s hidden commits', async ({ page }) => {
    const lanes = ['m', 'd', 'm', 'd', 'm', 'd', 'd', 'm', 'm']
    const day = Math.floor(new Date(2026, 10, 11, 12).getTime() / 1000)
    const graphData = lanes.map((lane, i) => ({
      index: i,
      col: lane === 'd' ? 1 : 0,
      color: lane === 'd' ? 1 : 0,
      up: i ? [{ from: 0, to: 0, color: 0, kind: 'trunk' }, { from: 1, to: 1, color: 1, kind: 'docs' }] : [],
      down: [{ from: 0, to: 0, color: 0, kind: 'trunk' }, { from: 1, to: 1, color: 1, kind: 'docs' }],
      width: 2,
      kind: lane === 'd' ? 'docs' : 'trunk',
      id: id(i),
      parents: 1,
      author: 'Ana Cruz',
      authorTime: day - i * 60,
      subject: `Commit number ${i}`,
    }))
    const refs = [branch('main', { head: true, branchKind: 'trunk' }), branch('gh-pages', { branchKind: 'docs' })]
    await open(page, 'graph', {
      graphData,
      graphRefs: { [id(0)]: [refs[0]], [id(1)]: [refs[1]] },
      responses: { Refs: refs, CommitSignatures: [], RepoPreferences: { hide: [], hideKinds: [], showKinds: [], foldableKinds: ['docs'], kinds: [] }, GraphViews: { view: 'horizontal', experimental: ['horizontal'] } },
    })
    await commit(page, 4).click({ position: { x: 20, y: 300 } })
    await page.keyboard.press('ArrowRight')
    // 5 and 6 are folded away: the next commit to land on is 7.
    await expect(commit(page, 7)).toHaveAttribute('aria-selected', 'true')
  })

  // #674: one commit dragged onto another.
  test('dragging one commit onto another asks what to do with the two', async ({ page }) => {
    await open(page, 'graph', scenario({ view: 'horizontal', experimental: ['horizontal'] }))
    const from = (await commit(page, 2).boundingBox())!
    const to = (await commit(page, 6).boundingBox())!
    await page.mouse.move(from.x + 20, from.y + 300)
    await page.mouse.down()
    await page.mouse.move(from.x + 40, from.y + 305, { steps: 3 })
    await page.mouse.move(to.x + 20, to.y + 300, { steps: 5 })
    await expect(commit(page, 6)).toHaveClass(/drop/)
    await expect(commit(page, 2)).toHaveClass(/lifted/)
    const before = (await events(page, 'select')).length
    await page.mouse.up()
    const drop = (await events(page, 'drop'))[0] as { index: number }[]
    expect(drop[0].index).toBe(2)
    expect(drop[2].index).toBe(6)
    await expect(commit(page, 6)).not.toHaveClass(/drop/)
    // The release didn't choose a commit.
    expect((await events(page, 'select')).length).toBe(before)
  })

  test('a press and release without moving is still a click', async ({ page }) => {
    await open(page, 'graph', scenario({ view: 'horizontal', experimental: ['horizontal'] }))
    await commit(page, 3).click({ position: { x: 20, y: 300 } })
    await expect(commit(page, 3)).toHaveAttribute('aria-selected', 'true')
    expect(await events(page, 'drop')).toHaveLength(0)
  })

  // #663: the scrollbar is marked as the timeline's ruler is.
  test('marks the scrollbar where the checked-out commit, a tag and a note are', async ({ page }) => {
    const marks = { loaded: 120, months: [{ row: 0, time: noon }, { row: 60, time: noon - 10 * DAY }], tips: [0], tags: [4, 90], notes: [30] }
    const s = scenario({ view: 'horizontal', experimental: ['horizontal'] })
    await open(page, 'graph', { ...s, responses: { ...s.responses, RulerMarks: marks } })
    const bar = page.locator('.bar')
    await expect(bar.locator('.tick .head')).toHaveCount(1)
    await expect(bar.locator('.tick .tags')).toHaveCount(2)
    await expect(bar.locator('.tick .notes')).toHaveCount(1)
    await expect(bar.locator('.month')).toHaveCount(1)
    // A tick three quarters of the way through the history sits three quarters along the bar.
    const box = (await bar.boundingBox())!
    const far = (await bar.locator('.tick').last().boundingBox())!
    expect((far.x - box.x) / box.width).toBeGreaterThan(0.7)
    expect((far.x - box.x) / box.width).toBeLessThan(0.8)
    // Pointing at one says what's there.
    await page.mouse.move(far.x, box.y + box.height / 2)
    await expect(bar).toHaveAttribute('title', '1 tag')
  })

  test('a click selects a commit and shows its subject in full below', async ({ page }) => {
    await open(page, 'graph', scenario({ view: 'horizontal', experimental: ['horizontal'] }))
    await commit(page, 3).click({ position: { x: 20, y: 300 } })
    await expect(commit(page, 3)).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('.detail')).toContainText('Commit number 3')
    await expect(page.locator('.detail')).toContainText('Ris Adams')
    expect(await lastSelected(page)).toBe(3)
  })

  test('Right goes to the older commit, Left to the newer, and Home and End to the ends', async ({ page }) => {
    await open(page, 'graph', scenario({ view: 'horizontal', experimental: ['horizontal'] }))
    await commit(page, 3).click({ position: { x: 20, y: 300 } })
    await page.keyboard.press('ArrowRight')
    await expect(commit(page, 4)).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    await expect(commit(page, 2)).toHaveAttribute('aria-selected', 'true')
    // The last commit is far off the right edge: the view goes to it.
    await page.keyboard.press('End')
    await expect(commit(page, 119)).toHaveAttribute('aria-selected', 'true')
    await expect(commit(page, 119)).toBeInViewport()
    await page.keyboard.press('Home')
    await expect(commit(page, 0)).toHaveAttribute('aria-selected', 'true')
    await expect(commit(page, 0)).toBeInViewport()
  })

  test('the wheel scrolls sideways', async ({ page }) => {
    await open(page, 'graph', scenario({ view: 'horizontal', experimental: ['horizontal'] }))
    await expect(commit(page, 0)).toBeInViewport()
    await view(page).hover({ position: { x: 300, y: 300 } })
    await page.mouse.wheel(0, 1320)
    await expect(commit(page, 32)).toBeInViewport()
    await expect(commit(page, 0)).not.toBeInViewport()
  })

  test('a right-click selects the commit and asks for its menu', async ({ page }) => {
    await open(page, 'graph', scenario({ view: 'horizontal', experimental: ['horizontal'] }))
    await commit(page, 5).click({ button: 'right', position: { x: 20, y: 300 } })
    await expect(commit(page, 5)).toHaveAttribute('aria-selected', 'true')
    expect(await events(page, 'context-row')).toEqual([[5]])
  })

  test('going back to the timeline keeps the selected commit', async ({ page }) => {
    await open(page, 'graph', scenario({ view: 'horizontal', experimental: ['horizontal'] }))
    await commit(page, 7).click({ position: { x: 20, y: 300 } })
    await pickView(page, 'Timeline')
    await expect(view(page)).toHaveCount(0)
    await expect(page.locator('.viewport')).not.toHaveAttribute('inert')
    expect(await calls(page, 'SetGraphView')).toEqual([['']])
    // Down from where the selection was left.
    await page.locator('.scroller').focus()
    await page.keyboard.press('ArrowDown')
    await expect.poll(() => lastSelected(page)).toBe(8)
  })
})

test.describe('experimental views in settings', () => {
  const prefs = { theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: '/usr/bin/git', cloneDir: '', zoom: 100 }

  test('are off until asked for, and a tick is saved', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs } })
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Views' }).click()
    const box = page.getByRole('checkbox', { name: 'Horizontal' })
    await expect(box).not.toBeChecked()
    await box.check()
    await expect.poll(async () => ((await calls(page, 'SetPreference')).find((c) => c[1] === 'experimentalViews')?.[0] as { experimentalViews: string[] } | undefined)?.experimentalViews).toEqual(['horizontal'])
  })

  test('shows one that is already on, and unticking it saves that', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: { ...prefs, experimentalViews: ['horizontal'] } } })
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Views' }).click()
    const box = page.getByRole('checkbox', { name: 'Horizontal' })
    await expect(box).toBeChecked()
    await box.uncheck()
    await expect.poll(async () => ((await calls(page, 'SetPreference')).find((c) => c[1] === 'experimentalViews')?.[0] as { experimentalViews: string[] } | undefined)?.experimentalViews).toEqual([])
  })
})

test.describe('several commits in the Horizontal view', () => {
  // #1018: the same clicks and keys as the timeline.
  const id = (i: number) => String(i).padStart(40, '0')
  const rows = Array.from({ length: 20 }, (_, i) => ({
    index: i,
    col: 0,
    color: 0,
    up: i ? [{ from: 0, to: 0, color: 0 }] : [],
    down: [{ from: 0, to: 0, color: 0 }],
    width: 1,
    id: id(i),
    parents: 1,
    author: 'A',
    authorTime: 1793500000 - i * 3600,
    subject: `Commit number ${i}`,
  }))
  const scenario = { graphData: rows, responses: { CommitSignatures: [], Refs: [], RepoPreferences: { hideKinds: [] }, GraphViews: { view: 'horizontal', experimental: ['horizontal'] } } }
  const commit = (page: Page, i: number) => page.getByRole('option', { name: new RegExp(`^Commit number ${i},`) })
  const selected = async (page: Page) => {
    const out: number[] = []
    for (let i = 0; i < 8; i++) if ((await commit(page, i).getAttribute('aria-selected')) === 'true') out.push(i)
    return out
  }
  const count = async (page: Page) => (await events(page, 'selection')).at(-1)?.[0]

  test('Ctrl and Shift select several, Shift and an arrow grow it, Escape goes back to one', async ({ page }) => {
    await open(page, 'graph', scenario)
    await commit(page, 1).click()
    await commit(page, 3).click({ modifiers: ['ControlOrMeta'] })
    await expect.poll(() => selected(page)).toEqual([1, 3])
    await expect.poll(() => count(page)).toBe(2)
    await commit(page, 5).click({ modifiers: ['Shift'] })
    await expect.poll(() => selected(page)).toEqual([3, 4, 5])
    await page.keyboard.press('Shift+ArrowRight')
    await expect.poll(() => selected(page)).toEqual([3, 4, 5, 6])
    await page.keyboard.press('Escape')
    await expect.poll(() => selected(page)).toEqual([6])
    await expect.poll(() => count(page)).toBe(0)
  })
})
