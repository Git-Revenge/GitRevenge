import { expect, test, type Page } from '@playwright/test'
import { branch, calls, events, open, pickView, tag } from './support'

// #652: an experimental view with a node for each branch and tag.
test.describe('the Map view', () => {
  const DAY = 24 * 60 * 60
  const id = (i: number) => String(i).padStart(40, '0')
  const now = Math.floor(Date.now() / 1000)
  const node = (name: string, kind: string, commits: number, days: number, over: object = {}) => ({ name, kind, commit: id(0), commits, updated: now - days * DAY, parent: '', head: false, ...over })
  const map = {
    trunk: node('main', 'trunk', 307, 0, { head: true, branchKind: 'trunk' }),
    nodes: [
      node('origin/gh-pages', 'remote', 65, 0),
      node('topic', 'branch', 1, 1, { commit: id(5) }),
      node('release/v0.8', 'branch', 0, 12),
      node('release/v0.7', 'branch', 56, 13),
      node('release/v0.6', 'branch', 9, 30),
      node('v0.11.0', 'tag', 58, 1, { commit: id(7) }),
      node('v0.7.0', 'tag', 47, 13, { parent: 'release/v0.7' }),
      node('6 older tags', 'tags', 72, 20, { tags: 6 }),
    ],
    branches: 6,
    tags: 8,
    moreBranches: 0,
  }
  const graphRefs = { [id(0)]: [branch('main', { head: true, branchKind: 'trunk' })], [id(5)]: [branch('topic')], [id(7)]: [tag('v0.11.0')] }
  const scenario = (over: object = {}, views: object = { view: 'map', experimental: ['map'] }) => ({
    graphRows: 30,
    graphRefs,
    responses: { CommitSignatures: [], Refs: [branch('main', { head: true, branchKind: 'trunk' })], RepoPreferences: { hideKinds: [] }, GraphViews: views, BranchMap: map, ...over },
  })
  const nodeOf = (page: Page, name: string) => page.locator(`.node[data-node$=":${name}"]`)
  const shapeWidth = async (page: Page, name: string) => (await nodeOf(page, name).locator('.shape').boundingBox())!.width

  test('is in the menu once switched on, and choosing it shows and saves it', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', scenario({}, { view: '', experimental: ['map'] }))
    await expect(page.locator('.map')).toHaveCount(0)
    await pickView(page, 'Map, experimental')
    await expect(nodeOf(page, 'main')).toBeVisible()
    expect(await calls(page, 'SetGraphView')).toEqual([['map']])
    await expect(page.locator('.viewport')).toHaveAttribute('inert', '')
  })

  test('says what it holds in the bar, where the commit count was, and puts the search away', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', scenario())
    await expect(page.locator('.status .meta')).toHaveText('6 branches · 8 tags')
    await expect(page.getByRole('combobox', { name: 'Search commits' })).toBeHidden()
  })

  test('names every node and says how many commits it has', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', scenario())
    await expect(nodeOf(page, 'main')).toContainText('307 commits')
    await expect(nodeOf(page, 'main')).toContainText('you’re here')
    await expect(nodeOf(page, 'topic')).toContainText('1 commit')
    await expect(nodeOf(page, 'release/v0.8')).toContainText('all in main')
    await expect(nodeOf(page, 'v0.11.0')).toContainText('58 commits')
    await expect(page.getByRole('button', { name: /^origin\/gh-pages\. Only on the remote\. 65 commits that aren't in main\./ })).toBeVisible()
  })

  test('draws more commits bigger, and each kind of node its own shape', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', scenario())
    await expect(nodeOf(page, 'main')).toBeVisible()
    expect(await shapeWidth(page, 'release/v0.7')).toBeGreaterThan(await shapeWidth(page, 'topic'))
    expect(await shapeWidth(page, 'main')).toBeGreaterThan(await shapeWidth(page, 'origin/gh-pages'))
    await expect(nodeOf(page, 'release/v0.8')).toHaveClass(/is-merged/)
    await expect(nodeOf(page, 'origin/gh-pages')).toHaveClass(/is-remote/)
    await expect(nodeOf(page, 'topic')).toHaveClass(/is-branch/)
    await expect(nodeOf(page, 'v0.11.0')).toHaveClass(/is-tag/)
  })

  test('sits what moved lately nearer the trunk than what has been still', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', scenario())
    const centre = async (name: string) => {
      const b = (await nodeOf(page, name).boundingBox())!
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    }
    const main = await centre('main')
    const far = async (name: string) => {
      const c = await centre(name)
      return Math.hypot(c.x - main.x, c.y - main.y)
    }
    expect(await far('topic')).toBeLessThan(await far('release/v0.7'))
    expect(await far('origin/gh-pages')).toBeLessThan(await far('release/v0.7'))
  })

  test('a click opens a node’s card, and Escape closes it and gives the focus back', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', scenario())
    await nodeOf(page, 'release/v0.8').click()
    const card = page.getByRole('group', { name: 'About release/v0.8' })
    await expect(card).toContainText("Nothing main doesn't have")
    await expect(nodeOf(page, 'release/v0.8')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Escape')
    await expect(card).toHaveCount(0)
    await expect(nodeOf(page, 'release/v0.8')).toBeFocused()
  })

  test('a tag’s card says what it counts and where it hangs', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', scenario())
    await nodeOf(page, 'v0.7.0').click()
    await expect(page.getByRole('group', { name: 'About v0.7.0' })).toContainText('47 commits since the tag before it, on release/v0.7')
    // The fold of older tags is older than the last ring: zooming out brings it in.
    await page.getByRole('button', { name: 'Zoom out' }).click()
    await nodeOf(page, '6 older tags').click()
    await expect(page.getByRole('group', { name: 'About 6 older tags' })).toContainText('6 tags older than the ones shown')
  })

  test('Show it in the timeline goes back to the rows and selects the commit', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', scenario())
    await nodeOf(page, 'topic').click()
    await page.getByRole('button', { name: 'Show it in the timeline' }).click()
    await expect(page.locator('.map')).toHaveCount(0)
    expect(await calls(page, 'SetGraphView')).toEqual([['']])
    await expect.poll(async () => ((await events(page, 'select')).at(-1)?.[0] as { index: number } | undefined)?.index).toBe(5)
  })

  test('Focus the timeline on it is offered for a local branch, and focuses the graph', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', scenario())
    await nodeOf(page, 'origin/gh-pages').click()
    await expect(page.getByRole('button', { name: 'Focus the timeline on it' })).toHaveCount(0)
    await nodeOf(page, 'topic').click()
    await page.getByRole('button', { name: 'Focus the timeline on it' }).click()
    await expect(page.locator('.map')).toHaveCount(0)
    expect(await calls(page, 'SetGraphFocus')).toEqual([['/repo', 'topic', false]])
  })

  test('a right-click on a branch asks for its commit’s menu', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', scenario())
    await nodeOf(page, 'topic').click({ button: 'right' })
    await expect.poll(() => events(page, 'context-row')).toEqual([[5]])
  })

  // #657: in a narrow panel the key and the rings' names covered the nodes.
  test('a narrow panel leaves the key and the rings’ names out', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', scenario())
    await expect(page.locator('.legend')).toBeVisible()
    await expect(page.locator('.ringname')).toHaveCount(2)
    await expect(page.getByRole('group', { name: 'Zoom' })).toBeVisible()
    await page.setViewportSize({ width: 400, height: 700 })
    await expect(page.locator('.legend')).toHaveCount(0)
    await expect(page.locator('.ringname')).toHaveCount(0)
    await expect(nodeOf(page, 'main')).toBeVisible()
  })

  // #662: the working tree, worktrees and stacks.
  test('marks the working tree against the checked-out branch, and a click opens it', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', { ...scenario(), wip: { changes: 3 } })
    const wip = page.getByRole('button', { name: '3 files changed. The working tree, on main.' })
    await expect(wip).toHaveText('3')
    const mark = (await wip.boundingBox())!
    const main = (await nodeOf(page, 'main').boundingBox())!
    const gap = Math.hypot(mark.x + mark.width / 2 - main.x - main.width / 2, mark.y + mark.height / 2 - main.y - main.height / 2)
    expect(gap).toBeLessThan(main.width / 2 + mark.width)
    await wip.click()
    expect(await events(page, 'wip')).toHaveLength(1)
  })

  test('has no working tree mark when the caller gives none', async ({ page }) => {
    await open(page, 'graph', scenario())
    await expect(nodeOf(page, 'main')).toBeVisible()
    await expect(page.getByRole('button', { name: /The working tree/ })).toHaveCount(0)
  })

  test('hangs a stacked branch off the one under it, and says where a worktree is', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    const stacked = { ...map, nodes: [node('base', 'branch', 3, 1, { worktree: '/code/wt-base' }), node('top', 'branch', 1, 0, { parent: 'base', stacked: true })], branches: 3, tags: 0 }
    await open(page, 'graph', scenario({ BranchMap: stacked }))
    const centre = async (name: string) => {
      const b = (await nodeOf(page, name).boundingBox())!
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    }
    const [top, base, main] = [await centre('top'), await centre('base'), await centre('main')]
    expect(Math.hypot(top.x - base.x, top.y - base.y)).toBeLessThan(Math.hypot(top.x - main.x, top.y - main.y))
    await expect(page.locator('line.stackline')).toHaveCount(1)
    await expect(nodeOf(page, 'base').locator('.badge')).toHaveAttribute('title', 'Checked out in the worktree at /code/wt-base')
    await nodeOf(page, 'top').click()
    await expect(page.getByRole('group', { name: 'About top' })).toContainText('Stacked on base.')
    await nodeOf(page, 'base').click()
    await expect(page.getByRole('group', { name: 'About base' })).toContainText('Checked out in the worktree at /code/wt-base.')
  })

  // #672: a node dragged somewhere stays there.
  test('a dragged node stays where it was dropped, and can be let go again', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', scenario())
    const centre = async (name: string) => {
      const b = (await nodeOf(page, name).boundingBox())!
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    }
    const from = await centre('topic')
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 60, from.y + 20, { steps: 4 })
    await page.mouse.move(1000, 140, { steps: 6 })
    await page.mouse.up()
    await expect(nodeOf(page, 'topic')).toHaveClass(/pinned/)
    const to = await centre('topic')
    expect(Math.abs(to.x - 1000)).toBeLessThan(4)
    expect(Math.abs(to.y - 140)).toBeLessThan(4)
    // Dropping it didn't open its card, and the place is kept for this repository.
    await expect(page.getByRole('group', { name: 'About topic' })).toHaveCount(0)
    expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('graph.map.pins:/repo') ?? '{}')))).toEqual(['branch:topic'])
    // Its card lets it go, for anyone not using a pointer's double-click.
    await nodeOf(page, 'topic').click()
    await page.getByRole('button', { name: 'Let it go back to its place' }).click()
    await expect(nodeOf(page, 'topic')).not.toHaveClass(/pinned/)
    const back = await centre('topic')
    expect(Math.hypot(back.x - from.x, back.y - from.y)).toBeLessThan(4)
    expect(await page.evaluate(() => localStorage.getItem('graph.map.pins:/repo'))).toBeNull()
  })

  test('the rings’ names sit on their rings', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', scenario())
    await expect(page.locator('.ringname')).toHaveText(['this week', 'last week'])
    const main = (await nodeOf(page, 'main').boundingBox())!
    const cx = main.x + main.width / 2
    const cy = main.y + main.height / 2
    const far = async (k: number) => {
      const b = (await page.locator('.ringname').nth(k).boundingBox())!
      return Math.hypot(b.x + b.width / 2 - cx, b.y + b.height / 2 - cy)
    }
    // The second ring touches the stage's top and bottom, and the first is inside it.
    expect(await far(1)).toBeGreaterThan(await far(0))
    expect(Math.abs((await far(1)) - (main.y + main.height / 2 - 41 - 6))).toBeLessThan(40)
  })

  // #684: remote-only branches under one path are one node, which opens.
  test('a group stands for several remote branches, and opens to show them', async ({ page }) => {
    await page.setViewportSize({ width: 1300, height: 760 })
    const group = node('origin/feature/', 'group', 0, 1, { branches: 312 })
    const members = Array.from({ length: 5 }, (_, i) => node(`origin/feature/f${i}`, 'remote', 2 + i, 1 + i, { parent: 'origin/feature/' }))
    await open(page, 'graph', scenario({ BranchMap: { ...map, nodes: [node('mine', 'branch', 2, 1), group], branches: 314, tags: 0 }, BranchMapGroup: { nodes: members, more: 307 } }))
    const g = nodeOf(page, 'origin/feature/')
    await expect(g).toHaveClass(/is-group/)
    await expect(g.locator('.shape')).toHaveText('312')
    await expect(g).toContainText('312 branches')
    await expect(nodeOf(page, 'origin/feature/f0')).toHaveCount(0)
    // Its branches aren't read until it's opened.
    expect(await calls(page, 'BranchMapGroup')).toEqual([])
    await g.click()
    const card = page.getByRole('group', { name: 'About origin/feature/' })
    await expect(card).toContainText('312 branches under origin/feature/, only on the remote.')
    await card.getByRole('button', { name: 'Show its branches' }).click()
    await expect(nodeOf(page, 'origin/feature/f0')).toBeVisible()
    await expect(nodeOf(page, 'origin/feature/f4')).toBeVisible()
    expect(await calls(page, 'BranchMapGroup')).toEqual([['/repo', 'origin/feature/']])
    await expect(card).toContainText("The 307 oldest of them aren't shown.")
    // They sit round their group, not round the trunk.
    const centre = async (name: string) => {
      const b = (await nodeOf(page, name).boundingBox())!
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    }
    const [f0, hub, main] = [await centre('origin/feature/f0'), await centre('origin/feature/'), await centre('main')]
    expect(Math.hypot(f0.x - hub.x, f0.y - hub.y)).toBeLessThan(Math.hypot(f0.x - main.x, f0.y - main.y))
    await card.getByRole('button', { name: 'Fold its branches away' }).click()
    await expect(nodeOf(page, 'origin/feature/f0')).toHaveCount(0)
  })

  test('the switch shows all branches, only local ones, or only remote ones, and remembers', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', scenario())
    const sw = page.getByRole('group', { name: 'Branches to show' })
    await expect(sw.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    await expect(nodeOf(page, 'origin/gh-pages')).toBeVisible()
    await sw.getByRole('button', { name: 'Local' }).click()
    await expect(nodeOf(page, 'origin/gh-pages')).toHaveCount(0)
    await expect(nodeOf(page, 'topic')).toBeVisible()
    await expect(nodeOf(page, 'v0.11.0')).toBeVisible()
    await sw.getByRole('button', { name: 'Remote' }).click()
    await expect(nodeOf(page, 'origin/gh-pages')).toBeVisible()
    await expect(nodeOf(page, 'topic')).toHaveCount(0)
    await expect(nodeOf(page, 'main')).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('graph.map.show:/repo'))).toBe('remote')
  })

  // #661: zoom changes what the rings mean.
  test('zooms out to months and in to a week of days, and no closer', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', scenario())
    const names = page.locator('.ringname')
    await expect(names).toHaveText(['this week', 'last week'])
    await page.getByRole('button', { name: 'Zoom out' }).click()
    await expect(names).toHaveText(['1 week', '2 weeks', '1 month', '2 months'])
    await expect(page.getByRole('group', { name: 'Zoom' })).toContainText('Two months')
    await page.getByRole('button', { name: 'Zoom in' }).click()
    await page.getByRole('button', { name: 'Zoom in' }).click()
    await expect(names).toHaveText(['today', '2 days', '3 days', '4 days', '5 days', '6 days', '1 week'])
    await expect(page.getByRole('button', { name: 'Zoom in' })).toBeDisabled()
    // The level is kept for this repository.
    expect(await page.evaluate(() => localStorage.getItem('graph.map.zoom:/repo'))).toBe('0')
  })

  // #683: what's older than the last ring is counted, not flung to the edge.
  test('counts what is older than the last ring, and a click on the count zooms out to it', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', scenario())
    await expect(nodeOf(page, 'main')).toBeVisible()
    // A branch that last moved a month ago, and a fold of tags from three weeks back.
    await expect(nodeOf(page, 'release/v0.6')).toHaveCount(0)
    const tally = page.getByRole('button', { name: '2 older' })
    await expect(tally).toBeVisible()
    await tally.click()
    await expect(page.getByRole('group', { name: 'Zoom' })).toContainText('Two months')
    await expect(nodeOf(page, 'release/v0.6')).toBeVisible()
    await expect(page.getByRole('button', { name: /older$/ })).toHaveCount(0)
  })

  test('zooms out no further than the oldest branch needs', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', scenario())
    await page.getByRole('button', { name: 'Zoom out' }).click()
    // The oldest node is a month old: two months holds everything.
    await expect(page.getByRole('button', { name: 'Zoom out' })).toBeDisabled()
    await nodeOf(page, 'main').focus()
    await page.keyboard.press('-')
    await expect(page.getByRole('group', { name: 'Zoom' })).toContainText('Two months')
    // Its menu goes no further either, and a level picked there is the zoom.
    await page.getByRole('button', { name: /^Zoom: / }).click()
    await expect(page.getByRole('menuitemradio')).toHaveText(['One week', 'Two weeks', 'Two months'])
    await page.getByRole('menuitemradio', { name: 'Two weeks' }).click()
    await expect(page.locator('.ringname')).toHaveText(['this week', 'last week'])
  })

  test('opens at the level that fits most of the repository', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    const old = { ...map, nodes: Array.from({ length: 10 }, (_, i) => node(`old-${i}`, 'branch', 2, 100 + i)), branches: 11, tags: 0 }
    await open(page, 'graph', scenario({ BranchMap: old }))
    await expect(page.getByRole('group', { name: 'Zoom' })).toContainText('Six months')
    await expect(nodeOf(page, 'old-3')).toBeVisible()
  })

  test('the wheel and the plus and minus keys zoom too', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', scenario())
    await page.locator('.map').hover({ position: { x: 900, y: 200 } })
    await page.mouse.wheel(0, 120)
    await expect(page.getByRole('group', { name: 'Zoom' })).toContainText('Two months')
    await nodeOf(page, 'main').focus()
    await page.keyboard.press('+')
    await expect(page.getByRole('group', { name: 'Zoom' })).toContainText('Two weeks')
    await page.keyboard.press('+')
    await expect(page.getByRole('group', { name: 'Zoom' })).toContainText('One week')
    await page.keyboard.press('-')
    await expect(page.getByRole('group', { name: 'Zoom' })).toContainText('Two weeks')
  })

  test('says so when the repository has no branch to draw', async ({ page }) => {
    await open(page, 'graph', scenario({ BranchMap: { trunk: node('', 'trunk', 0, 0), nodes: [], branches: 0, tags: 0, moreBranches: 0 } }))
    await expect(page.locator('.map')).toContainText('No branches yet')
  })

  // #683: in a crowd a name shows only where it has room.
  test('in a crowd, names that would run together wait for the focus', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 800 })
    const many = Array.from({ length: 48 }, (_, i) => node(`origin/feature/SC2-${25000 + i}-a-long-name`, 'remote', 1 + (i % 7), i % 6))
    await open(page, 'graph', scenario({ BranchMap: { ...map, nodes: [node('mine', 'branch', 2, 1), ...many], branches: 50, tags: 0 } }))
    await expect(nodeOf(page, 'main')).toBeVisible()
    // A local branch gets its name before any remote one.
    await expect(nodeOf(page, 'mine').locator('.name')).toBeVisible()
    const quiet = page.locator('.node.quiet')
    expect(await quiet.count()).toBeGreaterThan(5)
    await expect(quiet.first().locator('.name')).toBeHidden()
    await quiet.first().focus()
    await expect(quiet.first().locator('.name')).toBeVisible()
    // The names that do show don't run over each other.
    const boxes = await page.locator('.node:not(.quiet):not(.is-trunk) .name').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ l: r.left, r: r.right, t: r.top, b: r.bottom })))
    expect(boxes.length).toBeGreaterThan(1)
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]
        const b = boxes[j]
        expect(a.r <= b.l + 2 || b.r <= a.l + 2 || a.b <= b.t + 2 || b.b <= a.t + 2).toBe(true)
      }
  })

  test('a remote-only branch has a fainter line than a local one', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 700 })
    await open(page, 'graph', scenario())
    await expect(nodeOf(page, 'main')).toBeVisible()
    await expect(page.locator('line.farline')).toHaveCount(1)
  })
})

test.describe('the Map view in settings', () => {
  const prefs = { theme: '', graphDensity: '', experimentalViews: [], updateChecks: true, gitPath: '', gitInUse: '/usr/bin/git', cloneDir: '', zoom: 100 }

  test('is one of the experimental views to switch on', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs } })
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Views' }).click()
    await page.getByRole('checkbox', { name: 'Map' }).check()
    await expect.poll(async () => ((await calls(page, 'SetPreference')).find((c) => c[1] === 'experimentalViews')?.[0] as { experimentalViews: string[] } | undefined)?.experimentalViews).toEqual(['map'])
  })
})
