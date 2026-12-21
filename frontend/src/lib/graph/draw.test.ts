import { describe, expect, it } from 'vitest'
import { authorSpan, clip, dayBounds, DATE_COLUMN, noteMarkSpan, helpMarkSpan, HELP_OFFSET, endCut, withoutKindFolder, noteBeforePlace, fitLabelColumn, LABEL_COLUMN, labelColumnNeed, moreLabels, elbow, graphWidth, initials, LANE_COUNT, laneActive, laneColor, laneVar, laneWindow, laneX, layoutColumns, mainRemote, METRICS, refColumnWidth, refLabels, laterSaid, SEAL_OFFSET, relativeTime, remoteOf, repeatsAuthor, setLaneColors, sortRefs, selectionBar, hereNotePlace, HERE_NOTE, sameDay, dayLabel, timeLabel, metaLine, bisectRow, startsRun, RUN_PAUSE, dayLineLabel, dayLineSpoken, gapLabel, dayCountLabel, strongAbove, strongBelow, selectionWash, thinned, stripedRow, drawRow, pickedOutline } from './draw'
import type { Ref, Row } from './rowCache'

describe('graph geometry', () => {
  it('spaces lanes evenly in both densities', () => {
    for (const m of Object.values(METRICS)) expect(laneX(1, m) - laneX(0, m)).toBe(m.laneW)
  })

  it('caps the graph column width', () => {
    const m = METRICS.comfortable
    expect(graphWidth(3, 1000, m)).toBeLessThan(graphWidth(10, 1000, m))
    expect(graphWidth(500, 300, m)).toBe(300)
  })

  it('gives the timeline taller rows and drops the compact columns', () => {
    expect(METRICS.comfortable.rowH).toBeGreaterThan(METRICS.compact.rowH)
    const comfy = layoutColumns(1200, 100, 'comfortable')
    expect(comfy.authorW + comfy.dateW).toBe(0)
    const compact = layoutColumns(1200, 100, 'compact')
    expect(compact.authorW).toBeGreaterThan(0)
    expect(compact.dateW).toBeGreaterThan(0)
  })

  it('cycles colors, including for negative indexes', () => {
    const colors = Array.from({ length: LANE_COUNT }, (_, i) => `#00000${i}`)
    setLaneColors(colors)
    expect(laneColor(LANE_COUNT)).toBe(colors[0])
    expect(laneColor(-1)).toBe(colors[LANE_COUNT - 1])
    expect(laneVar(LANE_COUNT + 2)).toBe('var(--lane-2)')
  })
})

describe('columns', () => {
  it('gives labels a column when the window has room, and puts the message after the graph', () => {
    const lay = layoutColumns(1200, 100, 'compact')
    expect(lay.refW).toBe(refColumnWidth(1200))
    expect(lay.refW).toBeGreaterThan(0)
    expect(lay.textX).toBeGreaterThan(lay.refW + lay.graphW)
  })

  it('keeps labels inline in a narrow window', () => {
    const lay = layoutColumns(500, 100, 'compact')
    expect(lay.refW).toBe(0)
    expect(lay.textX).toBeGreaterThan(100)
  })

  it('lays the right-hand columns edge to edge, ending at the window', () => {
    const lay = layoutColumns(1200, 100, 'compact')
    expect(lay.authorX + lay.authorW).toBe(lay.dateX)
    expect(lay.dateX + lay.dateW).toBe(lay.shaX)
    expect(lay.shaX + lay.shaW).toBe(1200)
  })

  // #433: a seal touched the last digit of a date with a year in it.
  it("leaves room for a seal after the longest date", () => {
    const monoCharWidth = 7.3
    const longestDate = 'Sep 17, 2024'.length * monoCharWidth
    const sealRadius = 5.5
    expect(DATE_COLUMN - longestDate - (SEAL_OFFSET + sealRadius)).toBeGreaterThanOrEqual(8)
  })

  // #620: a note's mark has a slot of its own, left of the seal's.
  it("leaves room for a note's mark after the longest date, clear of the seal", () => {
    const monoCharWidth = 7.3
    const longestDate = 'Sep 17, 2024'.length * monoCharWidth
    const lay = layoutColumns(1200, 100, 'compact')
    const [from, to] = noteMarkSpan(lay)
    expect(from - (lay.dateX + longestDate)).toBeGreaterThanOrEqual(8)
    // The slot ends before the seal's ring begins.
    expect(to).toBeLessThanOrEqual(lay.shaX - SEAL_OFFSET - 5.5 + 2.5)
    expect(to - from).toBeGreaterThanOrEqual(16)
  })

  it('drops the date before the author as the window narrows', () => {
    expect(layoutColumns(900, 100, 'compact').dateW).toBe(0)
    expect(layoutColumns(900, 100, 'compact').authorW).toBeGreaterThan(0)
    expect(layoutColumns(700, 100, 'compact').authorW).toBe(0)
  })
})

describe('lanes', () => {
  const row = (col: number, author = 'Ana', parents = 1) => ({ col, author, parents }) as Row

  it("calls a lane busy where it holds the row's commit", () => {
    expect(laneActive(2, row(2), {})).toBe(true)
    expect(laneActive(1, row(2), {})).toBe(false)
  })

  it('keeps a lane busy between commits a row either side', () => {
    expect(laneActive(1, row(2), { prev: row(1), next: row(1) })).toBe(true)
    expect(laneActive(1, row(2), { prev: row(1), next: row(3) })).toBe(false)
    expect(laneActive(1, row(2), { prev: row(1) })).toBe(false)
  })

  it("spots an author's run on a lane, across one row of other work", () => {
    expect(repeatsAuthor(row(2), { prev: row(2) })).toBe(true)
    expect(repeatsAuthor(row(2), { prev: row(3), prev2: row(2) })).toBe(true)
  })

  it('breaks a run on another author, a merge, a gap or another lane', () => {
    expect(repeatsAuthor(row(2), { prev: row(2, 'Bo') })).toBe(false)
    expect(repeatsAuthor(row(2), { prev: row(2, 'Ana', 2) })).toBe(false)
    expect(repeatsAuthor(row(2, 'Ana', 2), { prev: row(2) })).toBe(false)
    expect(repeatsAuthor(row(2), { prev: row(3), prev2: row(4) })).toBe(false)
    expect(repeatsAuthor(row(2), {})).toBe(false)
  })
})

describe('the label column', () => {
  // One pixel a character, so widths are counts of characters.
  const ctx = { measureText: (s: string) => ({ width: s.length }) as TextMetrics }
  const branch = (short: string) => ({ name: `refs/heads/${short}`, short, kind: 'local', head: false, commit: '', upstream: '', ahead: 0, behind: 0, gone: false }) as Ref

  it('keeps a wanted width within its bounds', () => {
    expect(fitLabelColumn(60)).toBe(LABEL_COLUMN.min)
    expect(fitLabelColumn(180.4)).toBe(180)
    expect(fitLabelColumn(900)).toBe(LABEL_COLUMN.max)
  })

  it('takes the fitted width when the window has room for a column', () => {
    expect(refColumnWidth(1200, 200)).toBe(200)
    expect(refColumnWidth(1200, 900)).toBe(LABEL_COLUMN.max)
    expect(refColumnWidth(500, 200)).toBe(0)
    expect(layoutColumns(1200, 100, 'compact', 0, 'origin', 200).refW).toBe(200)
  })

  it('needs room for the first label, and for a count when there are more', () => {
    expect(labelColumnNeed(ctx, [], 'origin')).toBe(0)
    const one = labelColumnNeed(ctx, [branch('topic')], 'origin')
    // Margins of 8 either side, 14 of padding in the label, and the name.
    expect(one).toBe(8 + 5 + 14 + 8)
    // "+1" and the gap before it.
    expect(labelColumnNeed(ctx, [branch('topic'), branch('other')], 'origin')).toBe(one + 5 + 2)
  })

  it('counts the labels after the first', () => {
    expect(moreLabels(0)).toBe('')
    expect(moreLabels(1)).toBe('')
    expect(moreLabels(3)).toBe('+2')
  })
})

describe('elbow', () => {
  it('leaves a node sideways along its row, then turns down', () => {
    const e = elbow(0, 10, 50, 40, true)
    expect(e.before).toEqual([42, 10])
    expect(e.corner).toEqual([50, 10])
    expect(e.after).toEqual([50, 18])
    expect(e.end).toEqual([50, 40])
  })

  it('comes down, then turns in along the row to reach a node', () => {
    const e = elbow(50, 0, 0, 30, false)
    expect(e.before).toEqual([50, 22])
    expect(e.corner).toEqual([50, 30])
    expect(e.after).toEqual([42, 30])
    expect(e.end).toEqual([0, 30])
  })

  it('tightens the corner to fit a short hop', () => {
    const e = elbow(0, 0, 3, 30, true)
    expect(e.before).toEqual([0, 0])
    expect(e.after).toEqual([3, 3])
  })
})


describe('refLabels', () => {
  const ref = (short: string, kind: Ref['kind'], head = false) => ({ name: short, short, kind, head, commit: '', upstream: '', ahead: 0, behind: 0, gone: false }) as Ref
  const said = (refs: Ref[]) => refLabels(refs).map((l) => [l.text, l.remotes])

  it('swaps origin/ for the remote mark', () => {
    expect(said([ref('origin/feature/x', 'remote')])).toEqual([['feature/x', 1]])
  })

  it('folds a local branch and its origin counterpart into one label', () => {
    expect(said([ref('main', 'local', true), ref('origin/main', 'remote')])).toEqual([['main', 1]])
  })

  it('leaves a local branch that is not on origin alone', () => {
    expect(said([ref('wip', 'local'), ref('origin/other', 'remote')])).toEqual([
      ['wip', 0],
      ['other', 1],
    ])
  })

  it('keeps the prefix of a branch on just one other remote', () => {
    expect(said([ref('fork/x', 'remote')])).toEqual([['fork/x', 1]])
  })

  it('folds the same branch across remotes, counting them', () => {
    expect(said([ref('origin/x', 'remote'), ref('fork/x', 'remote'), ref('up/x', 'remote')])).toEqual([['x', 3]])
  })

  it('drops the prefix when several other remotes share the name', () => {
    expect(said([ref('fork/x', 'remote'), ref('up/x', 'remote')])).toEqual([['x', 2]])
  })

  it('folds a local branch with every remote that has the name', () => {
    expect(said([ref('main', 'local', true), ref('origin/main', 'remote'), ref('fork/main', 'remote')])).toEqual([['main', 2]])
  })

  it('counts from the upstream when a branch tracks another name', () => {
    const tracking = { ...ref('topic', 'local'), upstream: 'fork/feature/topic' }
    expect(said([tracking, ref('fork/feature/topic', 'remote'), ref('origin/feature/topic', 'remote')])).toEqual([['topic', 2]])
  })

  it('says where each name lives', () => {
    const places = (refs: Ref[]) => refLabels(refs).map((l) => l.places)
    expect(places([ref('main', 'local'), ref('origin/main', 'remote'), ref('fork/main', 'remote')])).toEqual([['local', 'origin', 'fork']])
    expect(places([ref('wip', 'local')])).toEqual([['local']])
    expect(places([ref('origin/x', 'remote')])).toEqual([['origin']])
    expect(places([ref('v1', 'tag')])).toEqual([[]])
  })

  it('keeps different branches apart', () => {
    expect(said([ref('origin/a', 'remote'), ref('fork/b', 'remote')])).toEqual([
      ['a', 1],
      ['fork/b', 1],
    ])
  })

  it('never folds a remote HEAD', () => {
    expect(said([ref('origin/HEAD', 'remote'), ref('fork/HEAD', 'remote')])).toEqual([
      ['origin/HEAD', 1],
      ['fork/HEAD', 1],
    ])
  })

  it('folds a local branch with the remote it tracks, whatever the remote is called', () => {
    const tracking = { ...ref('x', 'local'), upstream: 'fork/x' }
    expect(said([tracking, ref('fork/x', 'remote')])).toEqual([['x', 1]])
  })

  it('folds a branch with its upstream under a different name', () => {
    const tracking = { ...ref('topic', 'local'), upstream: 'origin/feature/topic' }
    expect(said([tracking, ref('origin/feature/topic', 'remote')])).toEqual([['topic', 1]])
  })

  it("doesn't fold a tracking branch with its namesake on the main remote", () => {
    const tracking = { ...ref('x', 'local'), upstream: 'fork/x' }
    expect(said([tracking, ref('origin/x', 'remote')])).toEqual([
      ['x', 0],
      ['x', 1],
    ])
  })

  it('leaves off the prefix of whichever remote is the main one', () => {
    const labels = refLabels([ref('github/x', 'remote'), ref('origin/y', 'remote')], 'github')
    expect(labels.map((l) => l.text)).toEqual(['x', 'origin/y'])
  })

  it('keeps every prefix when there is no main remote', () => {
    expect(refLabels([ref('a/x', 'remote')], '').map((l) => l.text)).toEqual(['a/x'])
  })

  it("doesn't fold a local branch into another remote's branch of the same name", () => {
    expect(said([ref('x', 'local'), ref('fork/x', 'remote')])).toEqual([
      ['x', 0],
      ['fork/x', 1],
    ])
  })

  it('leaves origin/HEAD whole, since "HEAD" alone would mislead', () => {
    expect(said([ref('origin/HEAD', 'remote')])).toEqual([['origin/HEAD', 1]])
  })

  it('marks tags and stashes, which are never on a remote', () => {
    expect(said([ref('v1.0', 'tag'), ref('stash@{0}', 'stash')])).toEqual([
      ['◆ v1.0', 0],
      ['≡ stash@{0}', 0],
    ])
  })
})

describe('mainRemote', () => {
  const ref = (short: string, kind: Ref['kind'], extra: Partial<Ref> = {}) => ({ name: short, short, kind, head: false, commit: '', upstream: '', ahead: 0, behind: 0, gone: false, ...extra }) as Ref

  it("takes the remote of the checked-out branch's upstream", () => {
    expect(mainRemote([ref('main', 'local', { head: true, upstream: 'github/main' }), ref('origin/main', 'remote')])).toBe('github')
  })

  it('falls back to origin, then to the only remote', () => {
    expect(mainRemote([ref('a/x', 'remote'), ref('origin/x', 'remote')])).toBe('origin')
    expect(mainRemote([ref('main', 'local', { head: true }), ref('github/x', 'remote')])).toBe('github')
  })

  it('has none when it cannot tell', () => {
    expect(mainRemote([ref('a/x', 'remote'), ref('b/x', 'remote')])).toBe('')
    expect(mainRemote([ref('main', 'local', { head: true })])).toBe('')
  })

  it('reads the remote from the front of the name', () => {
    expect(remoteOf({ short: 'fork/feature/x' })).toBe('fork')
    expect(remoteOf({ short: 'main' })).toBe('')
  })
})

describe('clip', () => {
  // One pixel per character.
  const ctx = { measureText: (s: string) => ({ width: s.length }) as TextMetrics }

  it('leaves text that fits alone', () => {
    expect(clip(ctx, 'hello', 10)).toBe('hello')
  })

  it('truncates with an ellipsis', () => {
    const out = clip(ctx, 'hello world', 6)
    expect(out).toBe('hello…')
  })

  it('handles no room at all', () => {
    expect(clip(ctx, 'hello', 0)).toBe('')
  })
})

// #1205: a cut in the middle lost the ticket number; the start of a name is what tells it apart.
describe('endCut', () => {
  // One pixel a character, so room is a count of characters.
  const ctx = { measureText: (s: string) => ({ width: s.length }) as TextMetrics }

  it('keeps a name that fits, however short', () => {
    expect(endCut(ctx, 'v1.0', 4)).toBe('v1.0')
  })

  it('cuts the end off, keeping the ticket number at the start', () => {
    expect(endCut(ctx, 'SC2-25402-keycloak-eks-adserver', 15)).toBe('SC2-25402-keyc…')
    expect(endCut(ctx, 'SC2-25415-fix-create-servicepack', 12)).toBe('SC2-25415-f…')
  })

  it('gives up when too little would be left', () => {
    expect(endCut(ctx, 'origin/feature/offline-cache', 9)).toBe('origin/f…')
    expect(endCut(ctx, 'origin/feature/offline-cache', 8)).toBeNull()
    expect(endCut(ctx, 'origin/feature/offline-cache', 0)).toBeNull()
  })

  it("keeps a tag's mark in front, and doesn't count it as part of the name", () => {
    expect(endCut(ctx, '◆ a-very-long-tag-name', 10)).toBeNull()
    expect(endCut(ctx, '◆ a-very-long-tag-name', 11)).toBe('◆ a-very-l…')
  })
})

describe('withoutKindFolder', () => {
  const feature = { kind: 'local' as const, branchKind: 'feature', kindPrefix: 'feature/' }

  it('leaves out the folder a kind is defined by, when the label shows the kind', () => {
    expect(withoutKindFolder('feature/SC2-25402-keycloak', feature)).toBe('SC2-25402-keycloak')
    // A remote's name in front stays.
    expect(withoutKindFolder('origin/feature/SC2-25402-keycloak', { ...feature, kind: 'remote' })).toBe('origin/SC2-25402-keycloak')
  })

  it('keeps the name whole without a kind folder, or on a label with no kind icon', () => {
    expect(withoutKindFolder('feature/x', { ...feature, kindPrefix: '' })).toBe('feature/x')
    expect(withoutKindFolder('feature/x', { ...feature, branchKind: '' })).toBe('feature/x')
    expect(withoutKindFolder('feature/x', { ...feature, kind: 'tag' })).toBe('feature/x')
  })

  it('puts a note before labels set against the graph, when there is room', () => {
    expect(noteBeforePlace(120, 60)).toBeGreaterThanOrEqual(8)
    expect(noteBeforePlace(40, 60)).toBeNull()
  })
})

describe('sortRefs', () => {
  const ref = (short: string, kind: 'local' | 'remote' | 'tag' | 'stash', head = false, branchKind = '') =>
    ({ name: short, short, kind, head, branchKind, commit: '', upstream: '', ahead: 0, behind: 0, gone: false }) as const
  const order = (refs: Ref[]) => sortRefs(refs).map((r) => r.short)

  it('ranks by what matters most', () => {
    const refs = [
      ref('stash@{0}', 'stash'),
      ref('dependabot/x', 'local', false, 'bot'),
      ref('gh-pages', 'local', false, 'docs'),
      ref('dev', 'local'),
      ref('feature/a', 'local', false, 'feature'),
      ref('staging', 'local', false, 'environment'),
      ref('v1', 'tag'),
      ref('release/1', 'local', false, 'release'),
      ref('main', 'local', false, 'trunk'),
      ref('wip', 'local', true),
    ]
    expect(order(refs)).toEqual(['wip', 'main', 'release/1', 'v1', 'staging', 'feature/a', 'dev', 'dependabot/x', 'gh-pages', 'stash@{0}'])
  })

  it("doesn't let a long run of ordinary branches push Trunk or a tag out", () => {
    const refs = [ref('a', 'local'), ref('b', 'local'), ref('v1', 'tag'), ref('origin/main', 'remote', false, 'trunk')]
    expect(order(refs).slice(0, 2)).toEqual(['origin/main', 'v1'])
  })

  it('puts local before remote at the same rank, and otherwise keeps the order given', () => {
    expect(order([ref('origin/b', 'remote'), ref('origin/a', 'remote'), ref('c', 'local')])).toEqual(['c', 'origin/b', 'origin/a'])
  })
})

describe('relativeTime', () => {
  const now = Date.UTC(2026, 9, 29, 12) / 1000

  it('counts minutes, hours and days, then shows a date', () => {
    expect(relativeTime(now - 30, now)).toBe('now')
    expect(relativeTime(now - 14 * 60, now)).toBe('14m ago')
    expect(relativeTime(now - 5 * 3600, now)).toBe('5h ago')
    expect(relativeTime(now - 3 * 86400, now)).toBe('3d ago')
    expect(relativeTime(now - 30 * 86400, now)).not.toMatch(/ago|20\d\d/)
    expect(relativeTime(Date.UTC(2024, 0, 15) / 1000, now)).toMatch(/2024/)
  })
})

describe('initials', () => {
  it('takes the first and last word', () => {
    expect(initials('Ris Adams')).toBe('RA')
    expect(initials('Ana María de la Cruz')).toBe('AC')
    expect(initials('dependabot[bot]')).toBe('D')
    expect(initials('jane.doe')).toBe('JD')
    expect(initials('')).toBe('?')
  })
})

describe('laneWindow', () => {
  it('shows from the first lane when the nodes in view fit', () => {
    expect(laneWindow(0, 5, null, 10)).toBe(0)
  })

  it('scrolls right just far enough for the nodes in view', () => {
    expect(laneWindow(40, 45, null, 10)).toBe(36)
    expect(laneWindow(800, 801, null, 10)).toBe(792)
  })

  it('centres the selected node when the nodes in view are wider than the column', () => {
    expect(laneWindow(0, 900, 300, 10)).toBe(295)
    expect(laneWindow(100, 900, null, 10)).toBe(95)
  })
})

describe('selectionBar', () => {
  it("is a 3px bar at the left edge, inset 4px from the row's top and bottom", () => {
    expect(selectionBar(100, 52)).toEqual({ x: 0, y: 104, w: 3, h: 44, r: 2 })
    expect(selectionBar(0, 30)).toEqual({ x: 0, y: 4, w: 3, h: 22, r: 2 })
  })
})

describe('hereNotePlace', () => {
  it('sits a gap after the labels when the column has room, and stays away otherwise', () => {
    expect(hereNotePlace(40, 60, 150)).toBe(48)
    expect(hereNotePlace(40, 95, 150)).toBeNull()
    expect(hereNotePlace(0, 130, 150)).toBe(8)
    expect(HERE_NOTE).toMatch(/here/)
  })
})

describe('dayLabel', () => {
  const now = new Date(2026, 9, 29, 12).getTime() / 1000

  it('names today and yesterday, then the weekday and date, with the year once it differs', () => {
    expect(dayLabel(now - 3600, now)).toBe('Today')
    expect(dayLabel(now - 86400, now)).toBe('Yesterday')
    expect(dayLabel(new Date(2026, 9, 26, 9).getTime() / 1000, now)).toMatch(/26/)
    expect(dayLabel(new Date(2026, 9, 26, 9).getTime() / 1000, now)).not.toMatch(/2026/)
    expect(dayLabel(new Date(2024, 0, 15).getTime() / 1000, now)).toMatch(/2024/)
  })

  it('tells days apart by the local calendar', () => {
    const late = new Date(2026, 9, 28, 23, 50).getTime() / 1000
    const early = new Date(2026, 9, 29, 0, 10).getTime() / 1000
    expect(sameDay(late, early)).toBe(false)
    expect(sameDay(early, early + 3600)).toBe(true)
    expect(timeLabel(early)).toMatch(/\d/)
  })
})

describe('metaLine', () => {
  it('says who and when, and leaves the day to the day line', () => {
    const at = new Date(2026, 9, 29, 9).getTime() / 1000
    const m = metaLine({ author: 'Ana', authorTime: at })
    expect(m).toMatch(/^Ana · /)
    expect(m).not.toMatch(/Today|Yesterday|Oct/)
  })
})

// #839: a click on a row's author opens the card about them, so the row's drawing and its
// hit test must agree on where the name is.
describe('authorSpan', () => {
  // Every character one pixel wide, so a width is a length.
  const ctx = { save() {}, restore() {}, measureText: (s: string) => ({ width: s.length }) as TextMetrics, font: '', letterSpacing: '' } as unknown as CanvasRenderingContext2D
  const row = (author: string, over: Partial<Row> = {}): Row => ({ index: 0, col: 0, color: 0, up: [], down: [], width: 1, id: 'x', parents: 1, author, authorTime: 1793500000, subject: 's', ...over })

  it('is the name on the second line of a timeline row that starts a run', () => {
    const lay = layoutColumns(1200, 100, 'comfortable')
    const at = authorSpan(ctx, row('Sarah Lind'), lay, false)!
    expect(at.x0).toBe(lay.textX)
    // The name alone, not the time after it.
    expect(at.x1 - at.x0).toBe('Sarah Lind'.length)
    expect(at.y0).toBeGreaterThan(20)
    expect(at.y1).toBeLessThanOrEqual(lay.m.rowH)
  })

  it('is nothing on a timeline row that carries on a run, which names nobody', () => {
    expect(authorSpan(ctx, row('Sarah Lind'), layoutColumns(1200, 100, 'comfortable'), true)).toBeNull()
  })

  it('is the author column in compact, the whole height of the row', () => {
    const lay = layoutColumns(1200, 100, 'compact')
    const at = authorSpan(ctx, row('Sarah Lind'), lay, false)!
    expect(at.x0).toBe(lay.authorX)
    expect(at.x1 - at.x0).toBe(14) // a short name still gives something to hit
    expect([at.y0, at.y1]).toEqual([0, lay.m.rowH])
    const long = 'A Name Long Enough To Measure'
    expect(authorSpan(ctx, row(long), lay, false)!.x1 - lay.authorX).toBe(long.length)
  })

  // #1206: a ditto read as "the row above", often another branch's commit.
  it('is the whole name in a run of compact rows too, written faintly', () => {
    const lay = layoutColumns(1200, 100, 'compact')
    const long = 'A Name Long Enough To Measure'
    expect(authorSpan(ctx, row(long), lay, false)!.x1 - lay.authorX).toBe(long.length)
  })

  it('is nothing where compact has no room for an author column', () => {
    expect(authorSpan(ctx, row('Sarah Lind'), layoutColumns(700, 100, 'compact'), false)).toBeNull()
  })
})

// #623: the day is a line of its own.
describe('the day line', () => {
  const now = new Date(2026, 10, 10, 12).getTime() / 1000
  const day = (y: number, m: number, d: number, h = 9) => new Date(y, m - 1, d, h).getTime() / 1000

  it('names today and yesterday with their dates, and other days by weekday', () => {
    expect(dayLineLabel(day(2026, 11, 10), now)).toMatch(/^Today · \S+ 10$|^Today · 10 \S+$/)
    expect(dayLineLabel(day(2026, 11, 9), now)).toMatch(/^Yesterday · /)
    expect(dayLineLabel(day(2026, 11, 2), now)).toBe(dayLabel(day(2026, 11, 2), now))
    expect(dayLineLabel(day(2026, 11, 2), now)).not.toMatch(/Today|Yesterday/)
  })

  it('says the day in full for a screen reader', () => {
    expect(dayLineSpoken(day(2026, 11, 9), now)).toMatch(/^Yesterday, /)
    expect(dayLineSpoken(day(2026, 11, 9), now)).toMatch(/November/)
    expect(dayLineSpoken(day(2026, 11, 2), now)).not.toMatch(/Yesterday|2026/)
    expect(dayLineSpoken(day(2024, 3, 4), now)).toMatch(/2024/)
  })

  it('says nothing of a gap of a week or less', () => {
    expect(gapLabel(day(2026, 11, 10), day(2026, 11, 9))).toBe('')
    expect(gapLabel(day(2026, 11, 10), day(2026, 11, 3))).toBe('')
  })

  it('says a longer gap in weeks, then months, then years', () => {
    expect(gapLabel(day(2026, 11, 10), day(2026, 11, 2))).toBe('1 week earlier')
    expect(gapLabel(day(2026, 11, 10), day(2026, 10, 30))).toBe('2 weeks earlier')
    expect(gapLabel(day(2026, 11, 10), day(2026, 10, 20))).toBe('3 weeks earlier')
    expect(gapLabel(day(2026, 11, 10), day(2026, 8, 10))).toBe('3 months earlier')
    expect(gapLabel(day(2026, 11, 10), day(2024, 11, 10))).toBe('2 years earlier')
  })

  it('counts the commits, and the people once there is more than one', () => {
    expect(dayCountLabel(41, 1, true)).toBe('41 commits')
    expect(dayCountLabel(1, 1, true)).toBe('1 commit')
    expect(dayCountLabel(31, 6, true)).toBe('31 commits · 6 people')
  })

  it("marks a count that runs on past what's loaded", () => {
    expect(dayCountLabel(41, 1, false)).toBe('41+ commits')
    expect(dayCountLabel(1, 1, false)).toBe('1+ commits')
    expect(dayCountLabel(200, 3, false)).toBe('200+ commits · 3 people')
  })

  it('says how many the day had, under a filter that takes commits out', () => {
    expect(dayCountLabel(1, 1, true, { of: 3 })).toBe('1 of 3 commits')
    expect(dayCountLabel(2, 2, true, { of: 31 })).toBe('2 of 31 commits · 2 people')
    expect(dayCountLabel(1, 1, true, { of: 1 })).toBe('1 of 1 commit')
    // Until the day's count is known, and when it can't be right, it's the plain count.
    expect(dayCountLabel(1, 1, true, {})).toBe('1 commit')
    expect(dayCountLabel(4, 1, true, { of: 3 })).toBe('4 commits')
    expect(dayCountLabel(41, 1, false, { of: 90 })).toBe('41+ commits')
  })

  it('says how many match, under a filter that highlights', () => {
    expect(dayCountLabel(3, 1, true, { matches: 1 })).toBe('3 commits · 1 match')
    expect(dayCountLabel(31, 6, true, { matches: 12 })).toBe('31 commits · 6 people · 12 matches')
    expect(dayCountLabel(3, 1, true, { matches: 0 })).toBe('3 commits')
  })

  it('finds the day a time falls in, here', () => {
    const noon = new Date(2026, 10, 10, 12, 30).getTime() / 1000
    const [from, to] = dayBounds(noon)
    expect(new Date(from * 1000)).toEqual(new Date(2026, 10, 10))
    expect(new Date(to * 1000)).toEqual(new Date(2026, 10, 11))
    // The day's first second is in it, and the next day's isn't.
    expect(dayBounds(from)).toEqual([from, to])
    expect(dayBounds(to)[0]).toBe(to)
  })
})

// #622: a second line only when it has something to say.
describe('startsRun', () => {
  const at = (h: number, min = 0, d = 29) => new Date(2026, 9, d, h, min).getTime() / 1000
  const row = (author: string, authorTime: number, col = 0, parents = 1): Row => ({ index: 0, col, color: 0, up: [], down: [], width: 1, id: 'x', parents, author, authorTime, subject: 's' })

  it('is false for a commit carrying on its author\'s run: same lane, same day, soon after', () => {
    expect(startsRun(row('Ana', at(9)), { prev: row('Ana', at(10)) }, false)).toBe(false)
  })

  it('is true when the author changes on the lane', () => {
    expect(startsRun(row('Ben', at(9)), { prev: row('Ana', at(10)) }, false)).toBe(true)
  })

  it('is true for the first row of a day, whoever is above it', () => {
    expect(startsRun(row('Ana', at(23, 0, 28)), { prev: row('Ana', at(0, 30, 29)) }, false)).toBe(true)
    // Even half an hour apart, across midnight.
    expect(startsRun(row('Ana', at(23, 50, 28)), { prev: row('Ana', at(0, 10, 29)) }, false)).toBe(true)
  })

  it('is true after a pause of two hours, and not a minute before', () => {
    expect(RUN_PAUSE).toBe(7200)
    const prev = row('Ana', at(12))
    expect(startsRun(row('Ana', at(10, 1)), { prev }, false)).toBe(false)
    expect(startsRun(row('Ana', at(10, 0)), { prev }, false)).toBe(true)
    expect(startsRun(row('Ana', at(9, 0)), { prev }, false)).toBe(true)
  })

  it('measures the pause either way, for commits dated out of order', () => {
    expect(startsRun(row('Ana', at(13)), { prev: row('Ana', at(10)) }, false)).toBe(true)
  })

  it('is true for the checked-out commit, whatever is above it', () => {
    expect(startsRun(row('Ana', at(9)), { prev: row('Ana', at(10)) }, true)).toBe(true)
  })

  it('is true for a merge, and for the commit under one', () => {
    expect(startsRun(row('Ana', at(9), 0, 2), { prev: row('Ana', at(10)) }, false)).toBe(true)
    expect(startsRun(row('Ana', at(9)), { prev: row('Ana', at(10), 0, 2) }, false)).toBe(true)
  })

  it('looks past one row on another lane for the commit above on its own', () => {
    const elsewhere = row('Ben', at(10), 1)
    expect(startsRun(row('Ana', at(9)), { prev: elsewhere, prev2: row('Ana', at(10, 30)) }, false)).toBe(false)
    expect(startsRun(row('Ana', at(9)), { prev: elsewhere, prev2: row('Cy', at(10, 30)) }, false)).toBe(true)
    // Nothing on its lane within two rows: it starts one.
    expect(startsRun(row('Ana', at(9)), { prev: elsewhere, prev2: row('Ana', at(10, 30), 2) }, false)).toBe(true)
    expect(startsRun(row('Ana', at(9)), { prev: elsewhere }, false)).toBe(true)
  })

  it('is true until the row above has loaded', () => {
    expect(startsRun(row('Ana', at(9)), {}, false)).toBe(true)
  })
})

describe('bisectRow', () => {
  const colors = { bad: '#800' }
  const b = { terms: { z: 'bad', a: 'good', k: 'skip' }, inQuestion: new Set(['z', 'c', 'm']), current: 'c', found: '' }

  it('marks the commit under test, with its note and the band', () => {
    expect(bisectRow('c', b, colors)).toEqual({ extra: { mark: 'testing', band: true, note: 'testing this one' }, faded: false })
  })

  it('gives each answered commit its mark, and never fades it', () => {
    expect(bisectRow('z', b, colors)).toEqual({ extra: { mark: 'bad' }, faded: false })
    expect(bisectRow('a', b, colors)).toEqual({ extra: { mark: 'good' }, faded: false })
    expect(bisectRow('k', b, colors)).toEqual({ extra: { mark: 'skip' }, faded: false })
  })

  it('bands what is still in question and fades the rest', () => {
    expect(bisectRow('m', b, colors)).toEqual({ extra: { band: true }, faded: false })
    expect(bisectRow('old', b, colors)).toEqual({ extra: {}, faded: true })
  })

  it('fades nothing when the range is not known', () => {
    expect(bisectRow('old', { ...b, inQuestion: null }, colors)).toEqual({ extra: {}, faded: false })
  })

  it('marks the answer once found, and fades everything unanswered', () => {
    const done = { ...b, inQuestion: null, current: '', found: 'm' }
    expect(bisectRow('m', done, colors)).toEqual({ extra: { mark: 'found', note: 'it broke here', noteColor: '#800' }, faded: false })
    expect(bisectRow('old', done, colors)).toEqual({ extra: {}, faded: true })
    expect(bisectRow('a', done, colors).faded).toBe(false)
  })
})

describe('where a quiet line meets a full one', () => {
  const row = (col: number, over: Partial<Row> = {}) => ({ index: 0, col, color: 0, up: [], down: [], width: 2, id: 'x', parents: 1, author: 'a', authorTime: 0, subject: '', ...over }) as Row

  it('is strong at the top when the row above has its commit on the lane', () => {
    expect(strongAbove(1, { prev: row(1) })).toBe(true)
    expect(strongAbove(1, { prev: row(0) })).toBe(false)
    expect(strongAbove(1, {})).toBe(false)
  })

  it('is strong at the top when the row above sends a line down into the lane', () => {
    const merge = row(0, { down: [{ from: 0, to: 0, color: 0 }, { from: 0, to: 1, color: 3 }] })
    expect(strongAbove(1, { prev: merge })).toBe(true)
    // A line passing straight down the lane above is as quiet as this one.
    expect(strongAbove(1, { prev: row(0, { down: [{ from: 1, to: 1, color: 3 }] }) })).toBe(false)
  })

  it('is strong at the bottom when the row below has its commit on the lane or takes a line from it', () => {
    expect(strongBelow(1, { next: row(1) })).toBe(true)
    expect(strongBelow(1, { next: row(0, { up: [{ from: 1, to: 0, color: 3 }] }) })).toBe(true)
    expect(strongBelow(1, { next: row(0, { up: [{ from: 1, to: 1, color: 3 }] }) })).toBe(false)
  })
})

describe('the selected row\'s wash', () => {
  it('is whole up to where the words start, and still there at the far edge', () => {
    const stops: [number, string][] = []
    const ctx = { createLinearGradient: () => ({ addColorStop: (at: number, color: string) => void stops.push([at, color]) }) as unknown as CanvasGradient }
    selectionWash(ctx, 'rgba(203, 1, 98, 0.12)', 300, 1000)
    expect(stops[0]).toEqual([0, 'rgba(203, 1, 98, 0.12)'])
    expect(stops[1]).toEqual([0.3, 'rgba(203, 1, 98, 0.12)'])
    expect(stops[2][0]).toBe(1)
    expect(stops[2][1]).toBe('rgba(203, 1, 98, 0.0408)')
  })

  it('thins a colour a canvas can take, and leaves alone one it cannot read', () => {
    expect(thinned('rgba(226, 74, 138, 0.16)', 0.5)).toBe('rgba(226, 74, 138, 0.08)')
    expect(thinned('rgb(10 20 30 / 50%)', 0.5)).toBe('rgba(10, 20, 30, 0.25)')
    expect(thinned('#cb0162', 0.5)).toBe('rgba(203, 1, 98, 0.5)')
    expect(thinned('#cb016280', 0.5)).toBe('rgba(203, 1, 98, 0.251)')
    expect(thinned('oklch(0.5 0.2 20)', 0.5)).toBe('oklch(0.5 0.2 20)')
  })
})

// #1061: a branch labelled where its history last touched the focused path.
describe('a label whose branch is later', () => {
  const ref = (short: string, kind: Ref['kind'], extra: Partial<Ref> = {}) => ({ name: short, short, kind, head: false, commit: '', upstream: '', ahead: 0, behind: 0, gone: false, ...extra }) as Ref

  it('comes after the refs really on the commit, and says how far back its tip is', () => {
    const labels = refLabels([ref('main', 'local', { later: 26 }), ref('v1.2', 'tag'), ref('fix/gusts', 'local')])
    expect(labels.map((l) => l.text)).toEqual(['◆ v1.2', 'fix/gusts', 'main · 26 later'])
  })

  it('folds with its remote copy when both are later', () => {
    const labels = refLabels([ref('main', 'local', { later: 3 }), ref('origin/main', 'remote', { later: 3 })])
    expect(labels.map((l) => [l.text, l.places])).toEqual([['main · 3 later', ['local', 'origin']]])
  })

  it('names what it skipped over in its tooltip', () => {
    const [l] = refLabels([ref('main', 'local', { later: 26 })])
    expect(laterSaid(l, 'src/alerts/')).toBe("main's tip is 26 commits later; none of them touched src/alerts/")
    const [one] = refLabels([ref('main', 'local', { later: 1 })])
    expect(laterSaid(one, 'src/alerts/sms.js')).toBe("main's tip is 1 commit later, which didn't touch src/alerts/sms.js")
    const [here] = refLabels([ref('main', 'local')])
    expect(laterSaid(here, 'src/alerts/')).toBe('')
  })
})

// #1160: Phosphor's light version bands every other graph row, like green-bar printer paper.
describe('the green-bar stripe', () => {
  it('falls on every other commit, so the bands keep their place as the graph scrolls', () => {
    expect([0, 1, 2, 3, 4].map(stripedRow)).toEqual([false, true, false, true, false])
  })

  /** A canvas that notes each rectangle filled, with its colour. */
  function recorder() {
    const fills: { x: number; y: number; w: number; h: number; colour: string }[] = []
    const state: Record<string, unknown> = { globalAlpha: 1 }
    const ctx = new Proxy(state, {
      get(target, key: string) {
        if (key === 'fillRect') return (x: number, y: number, w: number, h: number) => fills.push({ x, y, w, h, colour: String(target.fillStyle) })
        if (key === 'measureText') return (text: string) => ({ width: text.length * 7, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
        if (key === 'createLinearGradient') return () => ({ addColorStop() {} })
        if (key in target) return target[key]
        return () => {}
      },
      set(target, key: string, value) {
        target[key] = value
        return true
      },
    }) as unknown as CanvasRenderingContext2D
    return { ctx, fills }
  }
  const row = (index: number) => ({ index, col: 0, color: 0, up: [], down: [], width: 1, id: 'a'.repeat(40), parents: 1, author: 'Ada', authorTime: 1793500000, subject: 'A commit' }) as unknown as Row
  const theme = { bg: '#f3f6ef', fg: '#16241a', soft: '#2b3f30', muted: '#4a604f', faint: '#506656', deep: '#dde7d4', selected: 'rgba(30, 110, 56, 0.1)', hover: 'rgba(22, 36, 26, 0.05)', tag: '#8a5c00', good: '#1e6e38', bad: '#a1302f', warn: '#7a5200', link: '#1e6e38', teal: '#24636e', note: '#7a5200', plum: '#24636e', edge: '#c2d0b7' }
  const lay = layoutColumns(900, 100, 'compact')
  const stripes = (fills: { colour: string }[]) => fills.filter((f) => f.colour === '#e7efe0')

  it('bands an odd row across its width, under everything else it wears', () => {
    const { ctx, fills } = recorder()
    drawRow(ctx, row(1), [], 40, lay, { ...theme, stripe: '#e7efe0' }, 1, 0, 0, 1793500000)
    expect(stripes(fills)).toEqual([{ x: 0, y: 40, w: lay.width, h: METRICS.compact.rowH, colour: '#e7efe0' }])
    // First, so the selection's wash lies over it.
    expect(fills[0].colour).toBe('#e7efe0')
  })

  it('leaves even rows plain, and every row in a theme with no stripe', () => {
    for (const [index, stripe] of [
      [2, '#e7efe0'],
      [1, undefined],
    ] as const) {
      const { ctx, fills } = recorder()
      drawRow(ctx, row(index), [], 40, lay, { ...theme, stripe }, 0, 0, 0, 1793500000)
      expect(stripes(fills)).toEqual([])
    }
  })
})

// #1205: labels sat at the left of their column, cut in the middle, with nothing tying them to
// their commit but their colour.
describe('a label in its column', () => {
  function recorder() {
    const texts: { text: string; x: number }[] = []
    const dashes: number[][] = []
    const state: Record<string, unknown> = { globalAlpha: 1 }
    const ctx = new Proxy(state, {
      get(target, key: string) {
        if (key === 'fillText') return (text: string, x: number) => texts.push({ text, x })
        if (key === 'setLineDash') return (d: number[]) => dashes.push(d)
        if (key === 'measureText') return (text: string) => ({ width: text.length * 7, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
        if (key === 'createLinearGradient') return () => ({ addColorStop() {} })
        if (key in target) return target[key]
        return () => {}
      },
      set(target, key: string, value) {
        target[key] = value
        return true
      },
    }) as unknown as CanvasRenderingContext2D
    return { ctx, texts, dashes }
  }
  const row = { index: 0, col: 2, color: 2, up: [], down: [], width: 3, id: 'a'.repeat(40), parents: 1, author: 'Ada', authorTime: 1793500000, subject: 'A commit' } as unknown as Row
  const theme = { bg: '#ffffff', fg: '#000000', soft: '#1a1a1a', muted: '#333333', faint: '#404040', deep: '#f0f0f0', selected: 'rgba(11, 62, 168, 0.1)', hover: 'rgba(0, 0, 0, 0.06)', tag: '#9e001c', good: '#0a5a24', bad: '#9e001c', warn: '#663f00', link: '#0b3ea8', teal: '#00594f', note: '#663f00', plum: '#5c1a8a', edge: '#595959' }
  const ref = { name: 'refs/heads/feature/SC2-1-keycloak', short: 'feature/SC2-1-keycloak', kind: 'local', commit: 'a'.repeat(40), branchKind: 'feature', kindPrefix: 'feature/' } as unknown as Ref

  it('sits against the graph without its kind folder, with a dotted line to its commit', () => {
    const lay = layoutColumns(1280, 100, 'comfortable', 0, 'origin', 200)
    const { ctx, texts, dashes } = recorder()
    drawRow(ctx, row, [ref], 40, lay, theme, 0, 0, 0, 1793500000)
    const label = texts.find((t) => t.text.startsWith('SC2-1'))!
    expect(label.text).toBe('SC2-1-keycloak')
    expect(texts.some((t) => t.text.includes('feature/'))).toBe(false)
    // Over on the right of its 200 px column: a label at its left would start its words by 30.
    expect(label.x).toBeGreaterThan(60)
    expect(dashes).toContainEqual([1.5, 3])
  })
})

// #1204: a row says what a merge brought in, and draws a ticket key apart before the words.
describe('what a row says', () => {
  /** A canvas that notes each text written, with its colour and font. */
  function texts() {
    const out: { text: string; colour: string; font: string; x: number }[] = []
    const state: Record<string, unknown> = { globalAlpha: 1, font: '' }
    const ctx = new Proxy(state, {
      get(target, key: string) {
        if (key === 'fillText') return (text: string, x: number) => out.push({ text, colour: String(target.fillStyle), font: String(target.font), x })
        if (key === 'measureText') return (text: string) => ({ width: text.length * 7, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
        if (key === 'createLinearGradient') return () => ({ addColorStop() {} })
        if (key in target) return target[key]
        return () => {}
      },
      set(target, key: string, value) {
        target[key] = value
        return true
      },
    }) as unknown as CanvasRenderingContext2D
    return { ctx, out }
  }
  const row = { index: 0, col: 0, color: 0, up: [], down: [], width: 1, id: 'a'.repeat(40), parents: 1, author: 'Ada', authorTime: 1793500000, subject: 'HB-12: tidy the docs' } as unknown as Row
  const theme = { bg: '#ffffff', fg: '#000000', soft: '#1a1a1a', muted: '#333333', faint: '#404040', deep: '#f0f0f0', selected: 'rgba(11, 62, 168, 0.1)', hover: 'rgba(0, 0, 0, 0.06)', tag: '#9e001c', good: '#0a5a24', bad: '#9e001c', warn: '#663f00', link: '#0b3ea8', teal: '#00594f', note: '#663f00', plum: '#5c1a8a', edge: '#595959' }
  const lay = layoutColumns(900, 100, 'compact')

  it('draws the key in the link colour, then the words after it', () => {
    const { ctx, out } = texts()
    drawRow(ctx, row, [], 40, lay, theme, 0, 0, 0, 1793500000, undefined, {}, { said: { key: 'HB-12', text: 'tidy the docs', quiet: false } })
    const key = out.find((t) => t.text === 'HB-12')!
    const words = out.find((t) => t.text === 'tidy the docs')!
    expect(key.colour).toBe(theme.teal)
    expect(words.colour).toBe(theme.fg)
    expect(words.x).toBeGreaterThan(key.x)
    expect(out.some((t) => t.text === row.subject)).toBe(false)
  })

  it('says a back-merge quietly, in italics', () => {
    const { ctx, out } = texts()
    drawRow(ctx, { ...row, parents: 2, sync: true }, [], 40, lay, theme, 0, 0, 0, 1793500000, undefined, {}, { said: { key: '', text: 'Brought in develop', quiet: true } })
    const words = out.find((t) => t.text === 'Brought in develop')!
    expect(words.colour).toBe(theme.muted)
    expect(words.font).toMatch(/^italic /)
  })

  // #1206: a ditto read as "the row above", which is often another branch's commit.
  it('writes an author carrying on a run in a faint ink, never a ditto', () => {
    const wide = layoutColumns(1200, 100, 'compact')
    const { ctx, out } = texts()
    drawRow(ctx, row, [], 40, wide, theme, 0, 0, 0, 1793500000, undefined, { prev: { ...row, index: 1 } })
    const name = out.find((t) => t.text === 'Ada')!
    expect(name.colour).toBe(theme.faint)
    expect(out.some((t) => t.text === '〃')).toBe(false)
    // Its first commit of the run in the usual ink.
    const first = texts()
    drawRow(first.ctx, row, [], 40, wide, theme, 0, 0, 0, 1793500000)
    expect(first.out.find((t) => t.text === 'Ada')!.colour).toBe(theme.muted)
  })
})

// #1202: a back-merge or a pull is a small open ring, not a merge's ringed dot.
describe('a back-merge or a pull', () => {
  /** A canvas that notes each circle and whether it was filled or stroked. */
  function circles() {
    const out: { r: number; how: 'fill' | 'stroke' }[] = []
    let last = 0
    const state: Record<string, unknown> = { globalAlpha: 1 }
    const ctx = new Proxy(state, {
      get(target, key: string) {
        if (key === 'arc') return (_x: number, _y: number, r: number) => (last = r)
        if (key === 'fill') return () => last && out.push({ r: last, how: 'fill' })
        if (key === 'stroke') return () => last && out.push({ r: last, how: 'stroke' })
        if (key === 'beginPath') return () => (last = 0)
        if (key === 'measureText') return (text: string) => ({ width: text.length * 7, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
        if (key === 'createLinearGradient') return () => ({ addColorStop() {} })
        if (key in target) return target[key]
        return () => {}
      },
      set(target, key: string, value) {
        target[key] = value
        return true
      },
    }) as unknown as CanvasRenderingContext2D
    return { ctx, out }
  }
  const merge = { index: 0, col: 0, color: 0, up: [], down: [], width: 1, id: 'a'.repeat(40), parents: 2, author: 'Ada', authorTime: 1793500000, subject: "Merge branch 'main' into topic" } as unknown as Row
  const theme = { bg: '#ffffff', fg: '#000000', soft: '#1a1a1a', muted: '#333333', faint: '#404040', deep: '#f0f0f0', selected: 'rgba(11, 62, 168, 0.1)', hover: 'rgba(0, 0, 0, 0.06)', tag: '#9e001c', good: '#0a5a24', bad: '#9e001c', warn: '#663f00', link: '#0b3ea8', teal: '#00594f', note: '#663f00', plum: '#5c1a8a', edge: '#595959' }
  const lay = layoutColumns(900, 100, 'compact')

  it('is drawn as an open ring, where a merge is a ringed dot', () => {
    const plain = circles()
    drawRow(plain.ctx, merge, [], 40, lay, theme, 0, 0, 0, 1793500000)
    expect(plain.out.filter((c) => c.how === 'stroke')).toEqual([])
    const sync = circles()
    drawRow(sync.ctx, { ...merge, sync: true }, [], 40, lay, theme, 0, 0, 0, 1793500000)
    expect(sync.out.filter((c) => c.how === 'stroke')).toEqual([{ r: 4, how: 'stroke' }])
    // No dot in the middle of it.
    expect(sync.out.some((c) => c.how === 'fill' && c.r < 4)).toBe(false)
  })
})

// #1162: High Contrast outlines the picked row on the canvas, as it outlines whatever is picked
// elsewhere; the other themes draw rows as before.
describe('the picked row outline', () => {
  it('sits just inside the row, so it never overlaps the next', () => {
    expect(pickedOutline(100, 40, 800, 2)).toEqual({ x: 1, y: 101, w: 798, h: 38 })
  })

  /** A canvas that does nothing but note each outline drawn. */
  function recorder() {
    const strokes: { x: number; y: number; w: number; h: number; colour: string; width: number }[] = []
    const state: Record<string, unknown> = { globalAlpha: 1 }
    const ctx = new Proxy(state, {
      get(target, key: string) {
        if (key === 'strokeRect') return (x: number, y: number, w: number, h: number) => strokes.push({ x, y, w, h, colour: String(target.strokeStyle), width: Number(target.lineWidth) })
        if (key === 'measureText') return (text: string) => ({ width: text.length * 7, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
        if (key === 'createLinearGradient') return () => ({ addColorStop() {} })
        if (key in target) return target[key]
        return () => {}
      },
      set(target, key: string, value) {
        target[key] = value
        return true
      },
    }) as unknown as CanvasRenderingContext2D
    return { ctx, strokes }
  }
  const row = { index: 0, col: 0, color: 0, up: [], down: [], width: 1, id: 'a'.repeat(40), parents: 1, author: 'Ada', authorTime: 1793500000, subject: 'A commit' } as unknown as Row
  const theme = { bg: '#ffffff', fg: '#000000', soft: '#1a1a1a', muted: '#333333', faint: '#404040', deep: '#f0f0f0', selected: 'rgba(11, 62, 168, 0.1)', hover: 'rgba(0, 0, 0, 0.06)', tag: '#9e001c', good: '#0a5a24', bad: '#9e001c', warn: '#663f00', link: '#0b3ea8', teal: '#00594f', note: '#663f00', plum: '#5c1a8a', edge: '#595959' }
  const lay = layoutColumns(900, 100, 'compact')

  it('is drawn round the picked row in the ink colour when the theme asks', () => {
    const { ctx, strokes } = recorder()
    drawRow(ctx, row, [], 40, lay, { ...theme, pickedOutline: 2 }, 1, 0, 0, 1793500000)
    expect(strokes).toEqual([{ ...pickedOutline(40, METRICS.compact.rowH, lay.width, 2), colour: '#000000', width: 2 }])
  })

  it('is not drawn for a row that is not picked, or in a theme that does not ask', () => {
    for (const [picked, outline] of [
      [0, 2],
      [1, 0],
      [1, undefined],
    ] as const) {
      const { ctx, strokes } = recorder()
      drawRow(ctx, row, [], 40, lay, { ...theme, pickedOutline: outline }, picked, 0, 0, 1793500000)
      expect(strokes).toEqual([])
    }
  })
})

// #1366: a commit that says an AI tool helped wears a spark in a ring, in a slot of its own.
describe('the help mark', () => {
  /** A canvas that notes each ring drawn, with its centre and colour. */
  function rings() {
    const out: { x: number; y: number; r: number; colour: string }[] = []
    const state: Record<string, unknown> = { globalAlpha: 1, font: '' }
    const ctx = new Proxy(state, {
      get(target, key: string) {
        if (key === 'arc') return (x: number, y: number, r: number) => out.push({ x, y, r, colour: String(target.strokeStyle) })
        if (key === 'measureText') return (text: string) => ({ width: text.length * 7, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
        if (key === 'createLinearGradient') return () => ({ addColorStop() {} })
        if (key in target) return target[key]
        return () => {}
      },
      set(target, key: string, value) {
        target[key] = value
        return true
      },
    }) as unknown as CanvasRenderingContext2D
    return { ctx, out }
  }
  const row = { index: 0, col: 0, color: 0, up: [], down: [], width: 1, id: 'a'.repeat(40), parents: 1, author: 'Ada', authorTime: 1793500000, subject: 'A commit' } as unknown as Row
  const theme = { bg: '#ffffff', fg: '#000000', soft: '#1a1a1a', muted: '#333333', faint: '#404040', deep: '#f0f0f0', selected: 'rgba(11, 62, 168, 0.1)', hover: 'rgba(0, 0, 0, 0.06)', tag: '#9e001c', good: '#0a5a24', bad: '#9e001c', warn: '#663f00', link: '#0b3ea8', teal: '#00594f', note: '#663f00', plum: '#5c1a8a', edge: '#595959' }
  const plum = <T extends { colour: string; r: number }>(out: T[]) => out.filter((c) => c.colour === theme.plum && c.r === 6)

  for (const density of ['compact', 'comfortable'] as const) {
    it(`sits in its own slot in ${density}, signed and noted or not`, () => {
      const lay = layoutColumns(1200, 100, density)
      for (const [seal, noted] of [[undefined, false], ['good', true]] as const) {
        const { ctx, out } = rings()
        drawRow(ctx, row, [], 40, lay, theme, 0, 0, 0, 1793500000, seal, {}, { helped: true, noted })
        const marks = plum(out)
        expect(marks).toHaveLength(1)
        expect(marks[0].x).toBe(lay.shaX - HELP_OFFSET)
      }
    })
  }

  it('draws nothing on a row that says nothing', () => {
    const { ctx, out } = rings()
    drawRow(ctx, row, [], 40, layoutColumns(1200, 100, 'compact'), theme, 0, 0, 0, 1793500000, undefined, {}, { noted: true })
    expect(plum(out)).toEqual([])
  })

  it('leaves room after the longest date, clear of the note mark', () => {
    const longestDate = 'Sep 17, 2024'.length * 7.3
    const lay = layoutColumns(1200, 100, 'compact')
    const [from, to] = helpMarkSpan(lay)
    expect(from - (lay.dateX + longestDate)).toBeGreaterThanOrEqual(8)
    expect(to).toBeLessThan(noteMarkSpan(lay)[0])
    // The ring, 6 across each way, is inside the slot.
    expect(lay.shaX - HELP_OFFSET - 6.65).toBeGreaterThanOrEqual(from)
    expect(lay.shaX - HELP_OFFSET + 6.65).toBeLessThanOrEqual(to)
  })
})
