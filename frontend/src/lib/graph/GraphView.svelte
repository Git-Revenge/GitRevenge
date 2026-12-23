<script lang="ts">
  import { foldingKinds, kindFilterRows, kindInfo, KINDS, type KindFilterRow, type KindView } from '../branchKinds'
  import { foldDay, foldedAway, foldLabel, type Fold } from './folds'
  import { errorText } from '../errors'
  import { onMount, tick, untrack, type Snippet } from 'svelte'
  import { ALONE_STEPS, focusChipWidth, searchPlaceholder, SQUEEZE, squeezeWithChip } from '../barSqueeze'
  import { ArrivedCommits, CommitNotes, CommitRow, CommitRows, SelectedCommits, CommitSignatures, FindCount, ClearGraphFocus, GraphFocus, GraphOutOf, GraphRenamedFrom, HeadCommit, HistoryChanges, OwnMoveAge, GraphRows, NotedCommits, RepoPreferences, RulerMarks, SearchGraph, SetGraphFocus, SetKindView, TrailerFilterDays, TrailerSuggest } from '../../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
  import { findSummary } from '../find/find'
  import { changeMark, type ChangeMark, type HistoryChange, type HistoryOptions } from '../filters/history'
  import { session } from '../session.svelte'
  import { prefs } from '../prefs.svelte'
  import { copyText, openInBrowser } from '../native'
  import { onBackend } from '../events'
  import { repoReads } from '../repoReads'
  import { theme as colorTheme } from '../theme.svelte'
  import { formatShortcut, provideCommands } from '../commands.svelte'
  import Icon from '../ui/Icon.svelte'
  import Empty from '../ui/Empty.svelte'
  import { DUR, easeInk, fadeUp, labelsFold, labelsUnfold, menuOut, reducedMotion, stagger } from '../ui/motion'
  import KindFilter from './KindFilter.svelte'
  import { day } from '../thisClone'
  import Lazy from '../ui/Lazy.svelte'
  import type { MapNode } from './mapLayout'
  import ViewMenu from './ViewMenu.svelte'
  import { isRows, menuViews } from './views'
  import RefChip from './RefChip.svelte'
  import SearchSuggest from './SearchSuggest.svelte'
  import { completion, isKey, stepRow, type Suggestion, type Suggestions } from './suggest'
  import { leading } from '../fonts'
  import { uiThemeOf } from '../uiTheme'
  import { squeezeLanes } from './squeeze'
  import { saySubject } from './subject'
  import { linkStore } from '../links/links.svelte'
  import { bisectRow, setInterfaceFont, chipId, chipName, chipValue, type ChipSpan, DAY_H, dayBounds, dayCountLabel, dayLineLabel, dayLineSpoken, drawDayLine, drawFoldLine, drawRow, authorSpan, FOLD_H, FOLLOWER_H, TAIL_H, gapLabel, sameDay, sealOf, startsRun, graphWidth, LABEL_COLUMN, LABEL_FONT, labelColumnNeed, LANE_COUNT, laneAt, laneCapacity, laneVar, laneWindow, layoutColumns, mainRemote, METRICS, noteMarkSpan, helpMarkSpan, refColumnWidth, refLabels, setLaneColors, setHandFont, type LabelSpan, type Layout, type RefLabel, type Theme } from './draw'
  import { branchMove, headAway, headLabel, isOwnMove, LANDING, moveAnnouncement, tipsOf, type Tips } from './follow'
  import { loadLabelWidth, nextLabelWidth, REFIT_AFTER_MS, saveLabelWidth } from './labelColumn'
  import { RowCache, type Page, type Ref, type Row } from './rowCache'
  import { answerHelpNote, HELP_DOCS, HELP_NOTE, helpNoteDue, helpSpoken, helpTitle } from './help'
  import { anchorAt, anchorFor, anchorForBottom, clampToEnd, compareAnchors, distance, endAnchor, layout, moveBy, ownHeight, position, rowAt as viewRowAt, START, yOf, type Anchor, type SlotRow, type Slots, type ViewRow } from './rows'
  import { bandAlpha, boxFor, monthAt, monthLabel, percentThrough, placeTicks, positionFor, RULER_W, tickAt, tickSummary, TIP_BAND, tipBands, tipsWashed, unreadFrom, type MonthMark, type Tick } from './ruler'
  import { scrollMap } from './scrollMap'
  import { Washes, landWash } from './tween'
  import { add, between, fromRows, has, nearest, size, toggle, type Run, type Selected } from './selection'
  import type { BisectMarks } from '../bisect.svelte'

  let {
    path,
    onSelect,
    onContext,
    onDrop,
    onSelectedRefs,
    onSelection,
    onSelectionMenu,
    onNote,
    onAuthor,
    sparse = false,
    highlight = null,
    trailersUnread = 0,
    filterPicks = [],
    onFilterPick,
    pins = [],
    onFilterAdd,
    onFilterDrop,
    onFindInFiles,
    onHistorySearch,
    history = null,
    lead,
    tail,
    historySince = 0,
    wip,
    onFocusPath,
    onFileHistory,
    onChipWidth,
    toolsHost,
    squeeze,
    bisect = null,
  }: {
    path: string
    /** A bisect in progress (or a rebase, which marks its commits the same way), to mark in the graph: answers given, the commits still in
     * question, the commit under test and the answer. */
    bisect?: BisectMarks | null
    /** Somewhere else to put the header's tools (count, Kinds, density, search), such as the
     * caller's own toolbar, so the two share one bar. Without one they sit above the graph. */
    toolsHost?: HTMLElement | null
    /** How far the caller's bar has given way to stay on one line (see barSqueeze). Without it
     * the graph's own bar is measured. */
    squeeze?: number
    /** A row of the caller's own above the first commit, such as the working tree. It scrolls
     * with the history, and is told where the first lane and the messages are so it can line
     * up with them. */
    lead?: Snippet<[{ nodeX: number; textX: number }]>
    /** A row of the caller's own after the last commit, TAIL_H tall: where a shallow clone's
     * history stops (#1006). It scrolls with the history, and the lanes running on reach it. */
    tail?: Snippet
    /** Where a shallow clone's history starts, Unix seconds, or 0 for a whole one: the count
     * says "since" then. */
    historySince?: number
    /** The working tree, for a view that draws it itself where the rows use `lead`: how many
     * files have changed (null until known), whether its panel is showing, and how to show it. */
    wip?: { changes: number | null; active: boolean; open: () => void }
    /** Told the folder or file the graph is focused on (#1059), "" for none: the working tree
     * row counts only what's changed under it. */
    onFocusPath?: (path: string) => void
    /** Opens a file's own history, which follows renames: offered when the file the graph is
     * focused on was renamed at its oldest commit here (#1062). */
    onFileHistory?: (file: string) => void
    /** Told how wide the focus chip is with its name, 0 with no focus, for a caller whose bar
     * gives way in steps (#1072): the steps' widths leave the chip out. */
    onChipWidth?: (px: number) => void
    /** Right-click on a row, with the refs pointing at it and the mouse position. */
    onContext?: (row: Row, refs: Ref[], x: number, y: number) => void
    /** A row dragged onto another row. */
    onDrop?: (source: Row, sourceRefs: Ref[], target: Row, targetRefs: Ref[], x: number, y: number) => void
    /** A click on a commit's note mark, after the commit is selected. */
    onNote?: (row: Row) => void
    /** A smart filter is showing only its commits: they aren't neighbours, so their lane is
     * dashed. */
    sparse?: boolean
    /** A smart filter is highlighting its commits: each row says whether it's one, and the
     * rest fade. These are rows to tick on the ruler. */
    highlight?: number[] | null
    /** While a smart filter is on, the share of the history whose trailers aren't read yet:
     * the ruler's foot is hatched for it. */
    trailersUnread?: number
    /** The values the smart filter holds: a row's chip for one of them is filled. */
    filterPicks?: { key: string; value: string }[]
    /** Puts a trailer value in the smart filter, or takes it out if it's there: a click on a
     * pinned key's chip. Without it the chips are only read. */
    onFilterPick?: (key: string, value: string) => void
    /** The trailer keys pinned to rows, in order: Compact gives each a column, headed by its
     * name, while the message can spare the room. */
    pins?: { key: string; label: string }[]
    /** Adds a trailer value to the smart filter. With it, the search box suggests the keys
     * and values that what's typed could mean. */
    onFilterAdd?: (key: string, value: string) => void
    /** Takes the last value out of the smart filter: Backspace in an empty search box. */
    onFilterDrop?: () => void
    /** Looks for the text in the files (#980). With it, the search box offers that second,
     * with how many lines it would find. */
    onFindInFiles?: (text: string) => void
    /** Looks for the commits that add or remove the text (#982). With it, the search box
     * offers that after Find's row. */
    onHistorySearch?: (text: string) => void
    /** The history search in the smart filter, if there's one: each commit it found says what
     * it did with the text, "+1 map.js", beside its subject. key names its options. */
    history?: { key: string; found?: number; options: HistoryOptions } | null
    /** A click on a row's author, or Enter on the selected row: asks for the author's card.
     * x and y are where in the window to put it, under the row, and above is the row's top. */
    onAuthor?: (row: Row, x: number, y: number, above: number) => void
    /** auto is true for the automatic selection of HEAD when the graph first loads. */
    onSelect?: (row: Row | undefined, auto: boolean) => void
    /** Labels for the selected commit's refs, whenever they change. They can load after the selection. */
    onSelectedRefs?: (labels: RefLabel[]) => void
    /** Several commits selected (#1018), or null when it's back to one. The count comes at once;
     * the commits follow once read. */
    onSelection?: (selection: Selected | null) => void
    /** Right-click on a row of a selection of several: the menu for all of them. */
    onSelectionMenu?: (x: number, y: number) => void
  } = $props()

  /** The repository's main remote, whose prefix labels leave off. */
  let remote = 'origin'
  /** The Kinds filter's rows (ADR 0009). */
  let kindRows = $state<KindFilterRow[]>([])

  async function loadKinds() {
    const [refs, prefs] = await Promise.all([
      // The filter is optional: without these answers it just doesn't show.
      repoReads(path)
        .refs()
        .catch(() => []),
      RepoPreferences(path).catch(() => null),
    ])
    remote = mainRemote(refs as Ref[])
    schedule()
    kindRows = kindFilterRows(refs as Ref[], prefs?.hideKinds ?? [], prefs?.showKinds ?? [], prefs?.foldableKinds ?? [])
    foldKinds = foldingKinds(prefs?.foldableKinds ?? [], prefs?.showKinds ?? [])
    schedule()
    return refs as Ref[]
  }

  /** The kinds whose lanes fold to a line a day (Bot and Docs, unless shown in full), and the
   * folds opened this session, by their keys. Plain sets: the canvas repaints through schedule(). */
  let foldKinds = new Set<string>()
   
  let openFolds = new Set<string>()

  function toggleFold(fold: Fold, open = !openFolds.has(fold.key)) {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const next = new Set(openFolds)
    if (open) next.add(fold.key)
    else next.delete(fold.key)
    openFolds = next
    schedule()
  }

  /** Where the branches and HEAD were at the last reading, to tell what a reload moved. */
  let tips: Tips | null = null
  /** The checked-out commit's row, or -1 when it isn't in the graph (or isn't known yet). */
  let headRow = -1
  /** The commits that just arrived on a branch the view followed, until something else is
   * selected. */
  let arrived = new Set<string>()
  /** How many commits arrived above the checked-out commit that it hasn't been shown yet:
   * from a move the view followed, or on its upstream after a fetch. */
  let unseen = 0
  /** The button that goes to the checked-out commit, while that commit is out of view. */
  let goHead = $state<{ dir: 'up' | 'down' | 'out'; label: string; count: number } | null>(null)
  /** Whether the checked-out commit's row has been looked for since the graph last loaded. */
  let headLooked = false

  // The ruler: the scrollbar, with the history marked on it (see ruler.ts).
  /** The rows' id, which the ruler says it scrolls. One per graph: several can be open in tabs. */
  const gridId = `graph-rows-${Math.random().toString(36).slice(2, 8)}`
  let rulerEl = $state<HTMLDivElement>()
  let rulerCanvas = $state<HTMLCanvasElement>()
  /** Where the branches, tags, notes and months are among the rows read so far. */
  let marks: { loaded: number; months: MonthMark[]; tips: number[]; tags: number[]; notes: number[] } = { loaded: 0, months: [], tips: [], tags: [], notes: [] }
  let marksAt = 0
  async function loadMarks() {
    marksAt = performance.now()
    // The marks are decoration: without an answer the ruler is a plain scrollbar.
    const m = await RulerMarks(path).catch(() => null)
    if (!m) return
    marks = { loaded: m.loaded, months: m.months ?? [], tips: m.tips ?? [], tags: m.tags ?? [], notes: m.notes ?? [] }
    ticksFor = null
    schedule()
  }
  /** The box that shows what's in view, how far through the history that is, and what a
   * screen reader hears of it. */
  let box = $state({ top: 0, height: 0 })
  let through = $state(0)
  let throughText = $state('')
  /** The month under the box while it's dragged, and what the tick under the pointer is. */
  let dragMonth = $state('')
  let rulerTitle = $state('')
  /** The ticks as last placed, and what they were placed from. */
  let ticks: Tick[] = []
  /** Branch tips per band of the ruler, when there are too many for a tick each (#1206). */
  let bands: number[] = []
  let ticksFor: { count: number; height: number; head: number; matches: number[]; marks: typeof marks } | null = null
  /** How many slots show, as last painted. */
  let visibleSlots = 1
  /** A drag of the box: how far into the box it was grabbed. */
  let rulerDrag: { grab: number } | null = null

  /** Puts the view where a box with its top edge at `top` would show. */
  function rulerTo(top: number) {
    const height = viewHeight()
    glide = null
    // At the foot of its travel the box means the very end: the last row at the bottom of the
    // view, however tall the rows there turn out to be once they're read.
    if (top >= height - box.height - 0.5) setAnchor(endAnchor(slots, height))
    else setAnchor(anchorAt(slots, positionFor(top, visibleSlots, slots.count, height)))
    const when = monthAt(marks.months, Math.max(0, commitOf(anchor.index)))
    dragMonth = when === null ? '' : monthLabel(when)
  }
  /**
   * How much an element is drawn larger than it's laid out: the app's zoom times the graph's
   * text size (#1116). Pointer positions and boxes come in screen pixels; rows are laid out in
   * the element's own.
   */
  function zoomOf(el: HTMLElement | undefined): number {
    const w = el?.offsetWidth ?? 0
    return w > 0 ? el!.getBoundingClientRect().width / w : 1
  }
  /** A pointer's place in an element, in the element's own pixels. */
  function within(el: HTMLElement, p: { clientX: number; clientY: number } | { x: number; y: number }) {
    const r = el.getBoundingClientRect()
    const z = zoomOf(el)
    const x = 'clientX' in p ? p.clientX : p.x
    const y = 'clientY' in p ? p.clientY : p.y
    return { x: (x - r.left) / z, y: (y - r.top) / z }
  }
  function rulerDown(e: PointerEvent) {
    if (e.button !== 0 || !rulerEl) return
    const y = within(rulerEl, e).y
    // On the box: drag it from where it was taken. Off it: the box comes to the pointer, and
    // the drag carries on from its middle.
    const onBox = y >= box.top && y <= box.top + box.height
    rulerDrag = { grab: onBox ? y - box.top : box.height / 2 }
    rulerEl.setPointerCapture(e.pointerId)
    if (!onBox) rulerTo(y - rulerDrag.grab)
    e.preventDefault()
  }
  function rulerMove(e: PointerEvent) {
    if (!rulerEl) return
    const y = within(rulerEl, e).y
    if (rulerDrag) {
      rulerTo(y - rulerDrag.grab)
      return
    }
    const tick = tickAt(ticks, y)
    const title = tick ? tickSummary(tick) : ''
    if (title !== rulerTitle) rulerTitle = title
  }
  function rulerUp() {
    rulerDrag = null
    dragMonth = ''
  }

  /** Paints the ruler's track: the part of the history not read yet, the months, the ticks. */
  function drawRuler(h: number, th: Theme) {
    const count = slots.count
    const first = viewRows[0]?.slot ?? anchor.index
    const last = viewRows[viewRows.length - 1]?.slot ?? first
    visibleSlots = Math.max(1, last - first + 1)
    const at = position(slots, anchor)
    const next = boxFor(at, visibleSlots, count, h)
    if (Math.abs(next.top - box.top) > 0.25 || Math.abs(next.height - box.height) > 0.25) box = next
    const pct = percentThrough(at, visibleSlots, count)
    if (pct !== through) through = pct
    const text = span ? `Commit ${(Math.max(0, commitOf(first)) + 1).toLocaleString()} of ${loading && estimate > total ? 'about ' : ''}${span.toLocaleString()}` : ''
    if (text !== throughText) throughText = text
    if (!rulerCanvas) return
    const dpr = (window.devicePixelRatio || 1) * zoomOf(scroller)
    if (rulerCanvas.width !== Math.round(RULER_W * dpr) || rulerCanvas.height !== Math.round(h * dpr)) {
      rulerCanvas.width = Math.round(RULER_W * dpr)
      rulerCanvas.height = Math.round(h * dpr)
      rulerCanvas.style.width = `${RULER_W}px`
      rulerCanvas.style.height = `${h}px`
    }
    const ctx = rulerCanvas.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, RULER_W, h)
    // The rows not read yet: a hatched stretch at the foot. Going there reads them.
    const unreadRows = unreadFrom(slotOf(total), count, h)
    // Under a filter the trailers not read yet are hatched too: its matches there aren't known.
    // Where the filter took commits out the ruler spans the matches, so the foot is a token one.
    const unreadTrailers = trailersUnread > 0 && (sparse || highlight) ? (sparse ? h - 12 : Math.round(h * (1 - trailersUnread))) : null
    const unread = unreadRows === null ? unreadTrailers : unreadTrailers === null ? unreadRows : Math.min(unreadRows, unreadTrailers)
    if (unread !== null) {
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, unread, RULER_W, h - unread)
      ctx.clip()
      ctx.strokeStyle = th.muted
      ctx.globalAlpha = 0.28
      ctx.lineWidth = 1
      ctx.beginPath()
      for (let y = unread - RULER_W; y < h; y += 5) {
        ctx.moveTo(0, y + RULER_W)
        ctx.lineTo(RULER_W, y)
      }
      ctx.stroke()
      ctx.restore()
    }
    // A faint line where each month begins.
    ctx.fillStyle = th.muted
    ctx.globalAlpha = 0.22
    for (const m of marks.months) {
      if (!m.row) continue
      ctx.fillRect(1, Math.round((slotOf(m.row) / Math.max(1, count)) * h), RULER_W - 1, 1)
    }
    ctx.globalAlpha = 1
    const head = headRow >= 0 ? slotOf(headRow) : -1
    if (!ticksFor || ticksFor.count !== count || ticksFor.height !== h || ticksFor.head !== head || ticksFor.matches !== rulerMatches || ticksFor.marks !== marks) {
      const tips = marks.tips.map(slotOf)
      // Too many branch tips for a tick each: they're a wash under the other marks (#1206).
      const washed = tipsWashed(tips.length, h)
      ticks = placeTicks({ head, tips: washed ? [] : tips, tags: marks.tags.map(slotOf), notes: marks.notes.map(slotOf), matches: rulerMatches.map(slotOf) }, count, h)
      bands = washed ? tipBands(tips, count, h) : []
      ticksFor = { count, height: h, head, matches: rulerMatches, marks }
    }
    ctx.fillStyle = th.soft
    bands.forEach((n, b) => {
      if (!n) return
      ctx.globalAlpha = bandAlpha(n)
      ctx.fillRect(2, b * TIP_BAND, RULER_W - 4, TIP_BAND)
    })
    ctx.globalAlpha = 1
    // Each kind is a different length and place as well as a colour.
    for (const t of ticks) {
      const y = Math.round(t.y)
      if (t.tips) {
        ctx.fillStyle = th.soft
        ctx.fillRect(3, y, 6, 2)
      }
      if (t.tags) {
        ctx.fillStyle = th.note
        ctx.fillRect(3, y, 9, 2)
      }
      if (t.notes) {
        ctx.fillStyle = th.teal
        ctx.fillRect(9, y - 1, 4, 4)
      }
      if (t.matches) {
        ctx.fillStyle = th.link
        ctx.beginPath()
        ctx.arc(RULER_W / 2 + 0.5, y + 1, 2, 0, Math.PI * 2)
        ctx.fill()
      }
      if (t.head) {
        ctx.fillStyle = th.link
        ctx.fillRect(1, y - 1, RULER_W - 1, 4)
      }
    }
  }
  /** What a screen reader hears when the view follows a branch. */
  let announce = $state('')

  /** Reads the refs and HEAD again, and finds the checked-out commit's row. */
  async function readTips(): Promise<Tips> {
    const [refs, head] = await Promise.all([loadKinds(), HeadCommit(path).catch(() => null)])
    const next = tipsOf(refs, { branch: head?.branch ?? '', commit: head?.commit ?? '' })
    headRow = next.headCommit ? await CommitRow(path, next.headCommit).catch(() => -1) : -1
    headLooked = true
    schedule()
    return next
  }

  /** After a reload: keeps the selection on its commit, and, when the reload came of something
   * the person did that moved a branch, takes the view to that branch's new tip. */
  async function afterReload() {
    mapTick++
    const before = tips
    const now = await readTips()
    tips = now
    // A fetch moves no local branch: the view stays, and the button counts what's new upstream.
    if (before && now.head === before.head && now.headCommit === before.headCommit && now.behind > before.behind) unseen += now.behind - before.behind
    // Only a move the person made here is followed: the app says when it last ran something
    // that moves a branch. One made by another tool leaves the view alone.
    const age = await OwnMoveAge(path).catch(() => -1)
    const move = isOwnMove(age) ? branchMove(before, now) : null
    const [gone] = await Promise.all([followSelection(!!move), followPicks()])
    if (query) void runSearch()
    if (!move) return
    const got = move.from ? await ArrivedCommits(path, move.from, move.to).catch(() => null) : null
    arrived = new Set(got?.commits ?? [])
    const row = await CommitRow(path, move.to).catch(() => -1)
    if (row < 0) return
    if (move.to === now.headCommit) unseen = got?.total ?? 0
    glideTo(row, LANDING)
    // The tip is selected only when the person hadn't chosen a commit, or theirs is gone.
    if (!chosen || gone) selectWhenLoaded(row, true, move.to)
    announce = moveAnnouncement(move, got?.total ?? 0)
  }

  /** Takes the view to the checked-out commit, without selecting it. */
  function goToHead() {
    if (headRow < 0 && sparse && tips?.headCommit) announce = `${headLabel(tips.head, tips.headCommit)} isn’t in this filter`
    if (headRow < 0) return
    glideTo(headRow, LANDING)
    scroller.focus()
  }

  async function setKindView(kind: string, view: KindView) {
    await session.run(() => SetKindView(path, kind, view))
    await loadKinds()
  }

  /** What the graph is focused on, if anything: the opposite of hiding a branch. */
  let focus = $state<{ branch: string; stack: boolean } | null>(null)
  let focusLabel = $derived(focus ? (focus.stack ? `the stack of ${focus.branch}` : focus.branch) : '')

  /** The folder or file the graph is focused on (#1059), "" for none. */
  let focusPath = $state('')
  /** How many commits the history has without the path focus, for "265 of 1,410" (#1060); 0
   * until counted. */
  let outOf = $state(0)
  /** What the chip names: the branch, the path, or both. */
  let chipShown = $derived(!!focus || !!focusPath)
  let chipTitle = $derived(
    focusPath
      ? `Only the commits that changed something in ${focusPath}${focus ? ` on ${focusLabel}` : ''} are showing`
      : `Only ${focusLabel} and what it's built on are showing`,
  )

  /** What the focused file was called before its oldest commit here, when that commit renamed
   * it (#1062): the timeline follows no renames, so its history from before isn't here. */
  let renamedFrom = $state('')

  /** Asks for the whole history's count under a path focus, until it has arrived. */
  async function loadOutOf() {
    if (!focusPath) return
    const n = await GraphOutOf(path).catch(() => 0)
    if (focusPath) outOf = n
  }

  /** Asks whether the focused file was renamed where its history here begins. A folder never
   * is: git follows a rename for one file only. */
  async function loadRenamed() {
    if (!focusPath || focusPath.endsWith('/')) return
    const old = await GraphRenamedFrom(path).catch(() => '')
    if (focusPath) renamedFrom = old || ''
  }

  /** Whether the graph is focused, so a branch outside it can be explained. */
  export function focused(): boolean {
    return !!focus || !!focusPath
  }

  /** Reads the focus, reporting whether it's a new one to show from the top. */
  async function loadFocus(): Promise<boolean> {
    const was = focusLabel
    const wasPath = focusPath
    const next = await GraphFocus(path).catch(() => null)
    focus = next?.branch ? next : null
    if ((next?.path ?? '') !== focusPath) {
      focusPath = next?.path ?? ''
      outOf = 0
      renamedFrom = ''
      void loadOutOf()
      void loadRenamed()
      onFocusPath?.(focusPath)
    }
    return (!!focus && focusLabel !== was) || (!!focusPath && focusPath !== wasPath)
  }

  /** The chip's close button: ends a branch focus and a path focus both. */
  function stopFocusing() {
    void session.run(() => ClearGraphFocus(path))
  }

  /** Rows fetched beyond the viewport, so short scrolls never show blanks. */
  const OVERSCAN = 40
  /** The graph column never takes more than this share of the width. */
  const MAX_GRAPH_SHARE = 0.4
  /** How many rows past either edge of the screen a commit leaves its lane out of the rail
   * (#1203), so the lane widens just before the commit scrolls in. */
  const RAIL_MARGIN = 12

  let density = $derived(colorTheme.density)
  /** Whether the graph shows as its rows. An experimental view covers them instead: the rows
   * stay underneath, holding the selection and the search, and take no input meanwhile. */
  let rowsView = $derived(isRows(colorTheme.view))
  /** Goes up whenever the rows may have changed, for a view that reads them from the cache. */
  let rowsTick = $state(0)
  /** The Map view: whether it shows, when to read its branches and tags again, and what it
   * says it holds, which takes the commit count's place in the bar. */
  let mapView = $derived(colorTheme.view === 'map')
  let mapTick = $state(0)
  let mapSummary = $state('')

  /** Opens the timeline on a node of the map: at its commit, or focused on its branch. */
  async function showFromMap(node: MapNode, focusIt: boolean) {
    const ok = await session.run(async () => {
      if (focusIt) await SetGraphFocus(path, node.name, false)
      await colorTheme.setView(density === 'compact' ? 'compact' : 'timeline')
      return true
    })
    // A new focus reloads the graph and starts it from the top, which is the branch's tip.
    if (!ok || focusIt) return
    const row = await CommitRow(path, node.commit).catch(() => -1)
    if (row < 0) {
      session.error = `${node.name} points at a commit that isn't in the graph. It may be hidden, or outside what the graph is focused on.`
      return
    }
    await tick()
    reveal(row)
  }

  /** From an author's card in the Map: the timeline, searching for them. */
  async function searchFromMap(author: string) {
    const ok = await session.run(async () => {
      await colorTheme.setView(density === 'compact' ? 'compact' : 'timeline')
      return true
    })
    if (!ok) return
    query = author
    await tick()
    void runSearch()
  }

  /** A right-click on a map node: its commit's menu, for that branch or tag alone. */
  async function mapMenu(node: MapNode, x: number, y: number) {
    if (!onContext) return
    const at = await CommitRow(path, node.commit).catch(() => -1)
    if (at < 0) return
    const page = (await GraphRows(path, at, 1).catch(() => null)) as unknown as Page | null
    const row = page?.rows?.[0]
    if (!row) return
    const refs = page?.refs?.[row.id] ?? []
    const own = refs.filter((r) => r.short === node.name && (r.kind === 'tag') === (node.kind === 'tag'))
    onContext(row, own.length ? own : refs, x, y)
  }
  let rowH = $derived(METRICS[density].rowH)

  let scroller: HTMLDivElement
  let canvas: HTMLCanvasElement
  let total = $state(0)
  let loading = $state(true)
  let paused = $state(false)
  let estimate = $state(0)
  /** Rows the scroll area spans: the estimated whole history while it's still loading, so
   * the scrollbar is about right and scrolling past the loaded rows reads them in. */
  let span = $derived(loading && estimate > total ? estimate : total)

  let viewH = $state(0)
  /** The graph's own width, for squeezing its own bar when no caller says how far. */
  let ownWidth = $state(0)
  /** The focus chip's name as it would be with room, measured from a copy out of sight: the
   * chip itself loses its name in a squeezed bar, which would change the measure (#1072). */
  let chipNameW = $state(0)
  let chipW = $derived(chipShown && chipNameW ? focusChipWidth(chipNameW) : 0)
  $effect(() => onChipWidth?.(chipW))
  let level = $derived(squeeze ?? squeezeWithChip(ownWidth, ALONE_STEPS, chipW))
  /** Whether the search field is showing while the bar only has room for its icon. */
  let searchOpen = $state(false)
  let searchIconOnly = $derived(level >= SQUEEZE.search)

  /** Puts the caret in the search field, opening it first if it's only an icon. */
  async function focusSearch() {
    if (searchIconOnly && !searchOpen) {
      searchOpen = true
      await tick()
    }
    searchInput.focus()
    searchInput.select()
  }

  function closeSearch() {
    query = ''
    void runSearch()
    hideSuggestions()
    searchOpen = false
    scroller.focus()
  }

  // What the search box offers under what's typed: trailer keys and values, which filter the
  // graph when picked. Row 0 is always the text search, and it's where the keys start, so
  // Enter keeps moving between matches until an arrow key says otherwise.
  const suggestId = `suggest-${Math.random().toString(36).slice(2, 8)}`
  let suggested = $state<Suggestions | null>(null)
  // The list is up: asked for by typing or focus, until the box lets go of it.
  let suggestOpen = $state(false)
  let suggestAt = $state(0)
  let suggestedFor = ''
  let keepSuggestions = false
  let suggestTimer: ReturnType<typeof setTimeout> | undefined
  let suggestSeq = 0

  function hideSuggestions() {
    clearTimeout(suggestTimer)
    suggestSeq++
    suggested = null
    suggestOpen = false
    suggestedFor = ''
    suggestAt = 0
  }

  function suggestSoon() {
    clearTimeout(suggestTimer)
    if (!onFilterAdd && !onFindInFiles && !onHistorySearch) return
    if (!query.trim()) return hideSuggestions()
    suggestTimer = setTimeout(() => void suggest(), 120)
  }

  // Find in files' row says how many lines it would find: counted for the text as typed, a
  // newer count stopping the one before.
  let findCount = $state<string | undefined>()
  async function countFind(seq: number, q: string) {
    findCount = undefined
    const got = await FindCount(path, { text: q.trim(), matchCase: false, wholeWord: false, regex: false, untracked: false, rev: '', paths: [] }).catch(() => null)
    if (seq !== suggestSeq || q !== query || !got || got.superseded) return
    findCount = got.lines ? findSummary(got.lines, got.files) : 'nothing'
  }

  /** The text goes to Find in files, and the search box steps aside. */
  function findInFiles() {
    const q = query.trim()
    if (!q || !onFindInFiles) return
    hideSuggestions()
    onFindInFiles(q)
  }

  /** The text goes to a history search, which filters the graph, and the box empties. */
  function historySearch() {
    const q = query.trim()
    if (!q || !onHistorySearch) return
    query = ''
    hideSuggestions()
    void runSearch()
    onHistorySearch(q)
  }

  async function suggest() {
    const seq = ++suggestSeq
    const q = query
    if (onFindInFiles) void countFind(seq, q)
    const got = onFilterAdd ? await TrailerSuggest(path, q, 0).catch(() => null) : null
    if (seq !== suggestSeq || q !== query) return
    // The same text asked about again, as when the box gets the focus back, keeps the row
    // the keys are on.
    suggestAt = q === suggestedFor ? Math.min(suggestAt, (got?.items?.length ?? 0) + extraRows) : 0
    suggestedFor = q
    suggested = got
    suggestOpen = true
  }

  /** A value joins the filter and the box empties for the next one; a key is written in the
   * box, where its values are offered. */
  function pickSuggestion(item: Suggestion) {
    if (isKey(item)) return completeWith(item)
    onFilterAdd?.(item.key, item.value)
    query = ''
    hideSuggestions()
    void runSearch()
    searchInput.focus()
  }

  function completeWith(item: Suggestion) {
    query = completion(item)
    suggestAt = 0
    searchSoon()
    suggestSoon()
    searchInput.focus()
  }
  /** Moves the header into the caller's host while there is one, and back out with the graph.
   * Svelte keeps updating the node wherever it lives; it only needs taking away by hand, since
   * it's no longer under this component's root when the component goes.
   *
   * The host is read in an effect of its own: read here, a new host would undo all this and
   * start again, taking the header it's in now for its home. */
  function hosted(host: () => HTMLElement | null | undefined) {
    return (node: HTMLElement) => {
      const home = node.parentNode
      const before = node.nextSibling
      const place = (to: HTMLElement | null | undefined) => {
        if (to) {
          if (node.parentNode !== to) to.appendChild(node)
        } else if (home && node.parentNode !== home) home.insertBefore(node, before)
        node.classList.toggle('hosted', !!to)
      }
      place(untrack(host))
      $effect(() => place(host()))
      return () => node.remove()
    }
  }

  /** Rows above the first commit: the caller's lead row, if it gave one. */
  let leadRows = $derived(lead ? 1 : 0)
  /** Rows after the last commit: the caller's tail, if it gave one. */
  let tailRows = $derived(tail ? 1 : 0)
  /** The scroll area's height: every row at the density's height, which is what a row is until
   * it's loaded and its neighbours say otherwise. */
  let map = $derived(scrollMap((span + leadRows) * rowH + tailRows * TAIL_H, viewH))

  /**
   * The graph's rows, as slots (see rows.ts): the caller's lead row, if any, then one slot a
   * commit. Every commit's row is the density's height for now; the slots are where a row of
   * another height, or one that isn't a commit, is said.
   */
  let slotRows: { h: number; lead: SlotRow[]; rows: SlotRow[][] } | null = null
  const tailSlot: SlotRow[] = [{ kind: 'tail', h: TAIL_H }]
  const slots: Slots = {
    get count() {
      return span + leadRows + tailRows
    },
    rows(s: number) {
      if (slotRows?.h !== rowH) {
        const day: SlotRow = { kind: 'day', h: DAY_H }
        const fold: SlotRow = { kind: 'fold', h: FOLD_H }
        // The commit's own row: one that starts a run, one that carries it on, one folded away.
        const owns: SlotRow[] = [
          { kind: 'commit', h: rowH },
          { kind: 'commit', h: FOLLOWER_H },
          { kind: 'commit', h: 0 },
        ]
        // By its own row, then whether it has its day's line above it, then its fold's.
        const rows: SlotRow[][] = []
        for (const own of owns) rows.push([own], [day, own], [fold, own], [day, fold, own])
        slotRows = { h: rowH, lead: [{ kind: 'lead', h: rowH }], rows }
      }
      if (leadRows && s === 0) return slotRows.lead
      if (tailRows && s === span + leadRows) return tailSlot
      const i = s - leadRows
      const own = isHidden(i) ? 2 : isFollower(i) ? 1 : 0
      return slotRows.rows[own * 4 + (startsDay(i) ? 1 : 0) + (foldOf(i)?.head === i ? 2 : 0)]
    },
  }
  /** What's been worked out from the rows loaded, remembered until they change: the layout asks
   * about the same commits many times a frame. */
  const known = {
    version: -1,
    density: '',
    arrived: null as Set<string> | null,
    followers: new Map<number, boolean>(),
    days: new Map<number, boolean>(),
    dayStarts: new Map<number, number>(),
    dayInfo: new Map<number, { commits: number; people: number; complete: boolean; arrived: number; matches: number }>(),
    folding: null as Set<string> | null,
    /** Each day's folds by commit, by the day's first commit. */
    folds: new Map<number, Map<number, Fold>>(),
  }
  function fresh() {
    if (known.version === cache.version && known.density === density && known.arrived === arrived && known.folding === foldKinds) return known
    known.version = cache.version
    known.density = density
    known.arrived = arrived
    known.folding = foldKinds
    known.followers.clear()
    known.days.clear()
    known.dayStarts.clear()
    known.dayInfo.clear()
    known.folds.clear()
    return known
  }
  /** The fold commit i is in, if its lane folds: its lane's commits of the day as one line. It's
   * null for a commit whose day isn't loaded back to its start, which shows until it is. */
  function foldOf(i: number): Fold | null {
    if (!foldKinds.size) return null
    const row = cache.get(i)
    if (!row?.kind || !foldKinds.has(row.kind)) return null
    const start = dayStartOf(i)
    if (start < 0) return null
    const { folds } = fresh()
    let day = folds.get(start)
    if (!day) {
      const first = cache.get(start)!
      const commits = []
      for (let k = start; k < span && commits.length < DAY_SCAN; k++) {
        const r = cache.get(k)
        if (!r || !sameDay(first.authorTime, r.authorTime)) break
        commits.push({ index: k, kind: r.kind, col: r.col, authorTime: r.authorTime, labelled: cache.refsFor(r.id).length > 0 })
      }
      day = foldDay(commits, foldKinds)
      folds.set(start, day)
    }
    return day.get(i) ?? null
  }
  /** Whether commit i is folded out of sight. The selected commit and search matches always
   * show, so nothing is ever landed on that can't be seen. */
  // A commit in a folded lane shows when a search or a highlighting filter matches it.
  const isHidden = (i: number) => foldedAway(foldOf(i), openFolds, i === selected, matchRows.has(i) || !!(highlight && cache.get(i)?.match))
  /** The folding, as the Horizontal view asks about it: a fold there is a column, not a line. */
  const horizontalFolds = {
    of: (i: number) => {
      const fold = foldOf(i)
      return fold ? { key: fold.key, head: fold.head, count: fold.count, kind: fold.kind, open: openFolds.has(fold.key), label: foldLabel(fold.count, kindInfo(fold.kind)?.label ?? fold.kind) } : null
    },
    hidden: (i: number) => isHidden(i),
    step: (i: number, by: number) => stepCommits(i, by),
    toggle: (i: number) => {
      const fold = foldOf(i)
      if (fold) toggleFold(fold)
    },
  }
  /** Whether the keyboard can land on commit i: it shows, or it's the newest of a closed fold,
   * which is how the fold is reached. Landing there shows it, under its fold's line. */
  const canSelect = (i: number) => !isHidden(i) || foldOf(i)?.head === i
  /** The commit `by` rows on from commit i among those the keyboard can land on. */
  function stepCommits(i: number, by: number): number {
    const dir = by < 0 ? -1 : 1
    let at = i
    let last = i
    for (let left = Math.abs(by); left > 0; ) {
      at += dir
      if (at < 0 || at >= span) break
      if (!canSelect(at)) continue
      last = at
      left--
    }
    return last
  }
  /** Whether commit i takes one line in the timeline: it carries on a run (see startsRun). A row
   * that isn't loaded is taken to start one, and so are all rows in compact, which has no runs. */
  function isFollower(i: number): boolean {
    if (density === 'compact') return false
    const { followers } = fresh()
    let f = followers.get(i)
    if (f === undefined) {
      const row = cache.get(i)
      // A run is judged by the rows around it that are somebody's work: commits on a folding
      // lane, which mostly aren't showing, don't come between two commits of a run.
      const above = foldOf(i) ? i - 1 : aboveUnfolded(i)
      const above2 = foldOf(i) ? i - 2 : aboveUnfolded(above)
      f = !!row && !startsRun(row, { prev: cache.get(above), prev2: cache.get(above2) }, cache.refsFor(row.id).some((r) => r.head))
      followers.set(i, f)
    }
    return f
  }
  /** The nearest commit above commit i that isn't in a fold, or -1. */
  function aboveUnfolded(i: number): number {
    let k = i - 1
    while (k >= 0 && foldOf(k)) k--
    return k
  }
  /** Whether commit i is the first of its day in the timeline, and so has the day's line above
   * it. Compact has no day lines: its When column dates every row. */
  const startsDay = (i: number) => density !== 'compact' && isDayStart(i)
  /** Whether commit i is the first of its day, whichever the density: folds go by day in both. */
  function isDayStart(i: number): boolean {
    const { days } = fresh()
    let d = days.get(i)
    if (d === undefined) {
      const row = cache.get(i)
      const above = cache.get(i - 1)
      d = !!row && (i === 0 || (!!above && !sameDay(above.authorTime, row.authorTime)))
      days.set(i, d)
    }
    return d
  }
  /** How far a day is followed through the rows before giving up on counting it. */
  const DAY_SCAN = 5000
  /** The first commit of commit i's day, or -1 when it's above what's loaded. */
  function dayStartOf(i: number): number {
    const { dayStarts } = fresh()
    const had = dayStarts.get(i)
    if (had !== undefined) return had
    let at = i
    let start = -1
    for (let n = 0; n < DAY_SCAN && at >= 0 && cache.get(at); n++, at--) {
      const seen = dayStarts.get(at)
      if (seen !== undefined) {
        start = seen
        break
      }
      if (isDayStart(at)) {
        start = at
        break
      }
    }
    for (let k = i; k > at && k >= 0; k--) dayStarts.set(k, start)
    dayStarts.set(i, start)
    return start
  }
  /** What the day beginning at commit i holds, as far as it's loaded. */
  function dayInfoOf(i: number) {
    const { dayInfo } = fresh()
    let info = dayInfo.get(i)
    if (info) return info
    const first = cache.get(i)
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const people = new Set<string>()
    let commits = 0
    let came = 0
    let matches = 0
    let complete = true
    for (let k = i; first && k < span; k++) {
      const row = cache.get(k)
      if (!row || commits >= DAY_SCAN) {
        complete = false
        break
      }
      if (!sameDay(first.authorTime, row.authorTime)) break
      // A folding lane's commits are counted on its fold's line, not here.
      if (row.kind && foldKinds.has(row.kind)) continue
      commits++
      people.add(row.author)
      if (arrived.has(row.id)) came++
      if (row.match) matches++
    }
    info = { commits, people: people.size, complete, arrived: came, matches }
    dayInfo.set(i, info)
    return info
  }
  /** What the line above commit i says: the day, a long gap before it, what's new and the count. */
  function dayLineOf(i: number, now: number, stuck = false) {
    const row = cache.get(i)
    if (!row) return null
    const above = cache.get(i - 1)
    const gap = above ? gapLabel(above.authorTime, row.authorTime) : ''
    const info = dayInfoOf(i)
    return {
      label: dayLineLabel(row.authorTime, now) + (gap ? ` · ${gap}` : ''),
      count: dayCountLabel(info.commits, info.people, info.complete, dayFilter(row.authorTime, info.matches)),
      news: info.arrived ? `${info.arrived.toLocaleString()} new just now` : undefined,
      stuck,
    }
  }
  // What a smart filter adds to a day's count. Only these: how many commits the day had before
  // the filter, asked of the backend a few days at a time as their lines come into view.
  // Highlight: how many of the day's commits match.
  // These aren't drawn from by Svelte: the canvas reads them when it paints.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  let dayTotals = new Map<number, number>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  let dayAsked = new Set<number>()
  let dayWanted: number[] = []
  let dayTimer: ReturnType<typeof setTimeout> | undefined
  function dayFilter(time: number, matches: number): { of?: number; matches?: number } {
    if (highlight) return { matches }
    if (!sparse) return {}
    const [from, to] = dayBounds(time)
    const of = dayTotals.get(from)
    if (of === undefined && !dayAsked.has(from)) {
      dayAsked.add(from)
      dayWanted.push(from, to)
      clearTimeout(dayTimer)
      dayTimer = setTimeout(() => void askDays(), 60)
    }
    return { of }
  }
  async function askDays() {
    const spans = dayWanted
    dayWanted = []
    const totals = dayTotals
    const counts = (await TrailerFilterDays(path, spans).catch(() => null)) ?? []
    if (totals !== dayTotals) return // the graph was loaded again since
    if (counts.length * 2 !== spans.length) {
      // The history is still being looked through: asked again when the load ends.
      for (let i = 0; i < spans.length; i += 2) dayAsked.delete(spans[i])
      return
    }
    for (let i = 0; i < counts.length; i++) dayTotals.set(spans[i * 2], counts[i])
    schedule()
  }
  function forgetDays() {
    clearTimeout(dayTimer)
    dayTotals = new Map()
    dayAsked = new Set()
    dayWanted = []
  }
  /** How much of the view's top the stuck day line covers, as last painted. */
  let stuckH = 0
  /** Whether every row is one height, so the browser's own scrolling moves through them evenly:
   * true of compact, never of the timeline. */
  let evenRows = $derived(density === 'compact')
  /** How tall commit i's row is. */
  const heightOf = (i: number) => ownHeight(slots, slotOf(i))
  /** A commit's slot, and a slot's commit (-1 for the lead row's). */
  const slotOf = (i: number) => i + leadRows
  const commitOf = (slot: number) => slot - leadRows

  /** Where the view's top edge is. Nothing is measured from the top of the history: it's too
   * long to add up, and most of it isn't loaded. */
  let anchor: Anchor = START
  /** The rows in view as last painted, for finding what's under the pointer. */
  let viewRows: ViewRow[] = []
  /** Stands in for the place of a row too far above or below the view to be worth finding. */
  const FAR = 1e7
  /** How far commit i's row is from the view's top edge; FAR above or below when it's more than
   * three screens away. */
  function relY(i: number): number {
    if (i < 0) return -FAR
    const y = yOf(slots, anchor, slotOf(i), viewH, viewH * 3)
    return y ?? (slotOf(i) < anchor.index ? -FAR : FAR)
  }
  /** The fold whose line is at a height in the view, if any. */
  function foldAtY(y: number): Fold | null {
    if (y < stuckH) return null
    const r = viewRowAt(viewRows, y)
    return r?.kind === 'fold' ? foldOf(commitOf(r.slot)) : null
  }
  /** The fold whose line the pointer is on, by its key. */
  let hoveredFold = ''
  /** The commit whose row is at a height in the view, or -1. */
  function commitAtY(y: number): number {
    // The stuck day line covers the row under it.
    if (y < stuckH) return -1
    const r = viewRowAt(viewRows, y)
    return r?.kind === 'commit' ? commitOf(r.slot) : -1
  }
  /** Where the lead row is as of the last paint (null when out of view), and how wide rows are. */
  let leadY = $state<number | null>(0)
  let leadWidth = $state(0)
  /** Where the tail row is as of the last paint, null when out of view. */
  let tailY = $state<number | null>(null)
  /** The scrollTop last set from the anchor, so the scroll event that causes isn't read back.
   * Null when the next scroll isn't ours. */
  let setScroll: number | null = null

  /** The view's height, even before the first paint has measured it. */
  const viewHeight = () => viewH || scroller?.clientHeight || 0
  /** How far the scroller can scroll, and the anchor's position when it has. */
  const scrollRange = () => Math.max(0, map.spacer - viewHeight())
  const endPosition = () => position(slots, endAnchor(slots, viewHeight()))

  /** Moves the scrollbar to match the anchor: as far down its track as the anchor is through
   * the slots. No move means no scroll event, so nothing is marked as ours; a leftover mark
   * would swallow the person's next small scroll. */
  function placeScroller() {
    if (!scroller) return
    const end = endPosition()
    const next = end > 0 ? Math.round(Math.min(1, position(slots, anchor) / end) * scrollRange()) : 0
    if (Math.abs(scroller.scrollTop - next) < 1) return
    setScroll = next
    scroller.scrollTop = next
  }

  /** Puts the view's top edge at an anchor, kept inside the history. */
  function setAnchor(a: Anchor) {
    coasting = 0
    anchor = clampToEnd(slots, a, viewHeight())
    placeScroller()
    schedule()
  }

  /** Scrolls by a distance, through the rows as they are. */
  function scrollBy(dy: number) {
    glide = null
    setAnchor(moveBy(slots, anchor, dy))
  }

  function toStart() {
    glide = null
    setAnchor(START)
  }

  function onScroll() {
    const ours = setScroll !== null && Math.abs(scroller.scrollTop - setScroll) <= 1
    setScroll = null
    if (ours) return
    // A scroll that isn't ours is the person's, on the scrollbar or the wheel: it ends any
    // glide, and the view goes as far through the slots as the scrollbar is down its track.
    glide = null
    coasting = 0
    const range = scrollRange()
    anchor = range > 0 ? clampToEnd(slots, anchorAt(slots, (scroller.scrollTop / range) * endPosition()), viewHeight()) : START
    schedule()
  }

  /** The browser scrolls rows of one height evenly by itself. When the history is scaled to fit
   * a scroll area, or rows differ, the wheel is taken over so it moves at its normal speed. */
  function onWheel(e: WheelEvent) {
    if ((map.ratio === 1 && evenRows) || e.ctrlKey) return
    e.preventDefault()
    const unit = e.deltaMode === 1 ? rowH : e.deltaMode === 2 ? viewH : 1
    const dy = e.deltaY * unit
    // A wheel's notch is a jump of a hundred px or so, which the browser would have eased; a
    // touchpad sends many small moves, which are taken as they come.
    if (Math.abs(dy) < WHEEL_STEP || reducedMotion()) scrollBy(dy)
    else {
      glide = null
      coasting += dy
      schedule()
    }
  }
  /** What's left to scroll of the wheel notches taken so far, eased out over the next frames. */
  let coasting = 0
  /** A wheel move this big or bigger is a notch, not a touchpad's stream. */
  const WHEEL_STEP = 50
  /** The share of what's left that each frame takes. */
  const COAST = 0.28

  // Keep the scrollbar in step as the history's height changes while loading.
  $effect(() => {
    void map
    placeScroller()
  })
  let error = $state('')
  /** Fetching rows failed, separately from reading the history; clears when a fetch works. */
  let rowError = $state('')
  let selected = $state(-1)
  /** Several commits selected (#1018), as runs of rows; none while one is, the one in
   * `selected`. When there are several, `selected` is the one last clicked or stepped to. */
  let picks = $state.raw<Run[]>([])
  /** Where Shift+click and Shift+arrows select from: the last row clicked without Shift. */
  let pivot = -1
  /** The selection's commits, oldest first, once read: a reload finds them again by these. */
  let pickedIds: string[] = []
  let pickSeq = 0
  /** How strongly a selected row is washed when it isn't the one last clicked. */
  const PICKED = 0.55
  /** Over this many rows, Shift+click takes every row between, folded or not: telling which
   * are folded away means reading each. */
  const FOLD_CHECK_ROWS = 20_000

  /** One commit, alone: the selection as it always was. */
  function single(i: number, auto = false) {
    if (picks.length) setPicks([])
    pivot = i
    select(i, auto)
  }

  /** Selects these rows. One row is no selection of several: picks hold none. */
  function setPicks(runs: Run[], ids: string[] = []) {
    picks = size(runs) > 1 ? runs : []
    pickedIds = picks.length ? ids : []
    schedule()
    void reportPicks()
  }

  /** The rows from a to b that show: rows a fold hides are left out, as they can't be seen. */
  function shownBetween(a: number, b: number): Run[] {
    const [lo, hi] = [Math.min(a, b), Math.max(a, b)]
    if (!foldKinds.size || hi - lo > FOLD_CHECK_ROWS) return between(lo, hi)
    const rows: number[] = []
    for (let i = lo; i <= hi; i++) if (i === a || i === b || !isHidden(i)) rows.push(i)
    return fromRows(rows)
  }

  /** A click with Ctrl (⌘ on a Mac) or Shift: Ctrl adds or takes out one, Shift takes every
   * row shown between the last one clicked and this one, and both together add those. */
  function pickWith(i: number, ctrl: boolean, shift: boolean) {
    const now = picks.length ? picks : selected >= 0 ? between(selected, selected) : []
    if (shift) {
      const from = pivot >= 0 ? pivot : selected >= 0 ? selected : i
      const run = shownBetween(from, i)
      setPicks(ctrl ? add(now, run) : run)
      pivot = from
      select(i)
      return
    }
    const next = toggle(now, i)
    // The last one stays: there's always a selection.
    if (!next.length) return
    pivot = i
    setPicks(next)
    select(has(next, i) ? i : nearest(next, i))
  }

  /** Tells the panel beside the graph: the count at once, the commits once read, after the
   * clicking pauses. */
  async function reportPicks() {
    const seq = ++pickSeq
    if (!picks.length) {
      onSelection?.(null)
      return
    }
    const count = size(picks)
    announce = `${count.toLocaleString()} commits selected`
    onSelection?.({ count, info: null })
    await new Promise((r) => setTimeout(r, 120))
    if (seq !== pickSeq) return
    const sent = picks.map((r) => ({ lo: r.lo, hi: r.hi, loId: cache.get(r.lo)?.id ?? '', hiId: cache.get(r.hi)?.id ?? '' }))
    const info = await SelectedCommits(path, sent).catch(() => null)
    // A stale answer means a reload is on its way, and it follows the selection.
    if (seq !== pickSeq || !info || info.stale) return
    pickedIds = info.ids ?? []
    onSelection?.({ count: pickedIds.length, info })
  }

  /** After a reload, finds the selection's commits again. Those that are gone (rebased away,
   * reset past) or that a filter hides drop out of it. */
  async function followPicks() {
    if (!picks.length) return
    const ids = pickedIds
    const seq = ++pickSeq
    const rows = ids.length ? await CommitRows(path, ids).catch(() => null) : null
    if (seq !== pickSeq) return
    if (!rows) {
      setPicks([])
      return
    }
    setPicks(
      fromRows(rows),
      ids.filter((_, k) => rows[k] >= 0),
    )
    if (picks.length && !has(picks, selected)) select(nearest(picks, selected), true)
  }

  /** Back to one commit: the one last clicked. */
  export function clearSelection() {
    if (picks.length) single(selected)
  }

  /** Takes a commit out of the selection, by its row. */
  export function unpick(i: number) {
    if (!has(picks, i)) return
    const next = toggle(picks, i)
    setPicks(next)
    if (!has(next, selected)) select(nearest(next, selected))
  }

  /** The column positions as last drawn, for the header above the canvas. */
  let columns = $state<Layout>()
  /** The most lanes any row in view has used. The graph's width follows it, and only grows, so
   * the message column doesn't move while scrolling. A reload starts it again. */
  let widest = 1
  /** The graph's width while idle lanes are squeezed into the rail (#1203): it only grows, as
   * widest does, and starts again with it. */
  let railW = 0

  /** The label column's width: what someone dragged it to in this repository, else what the
   * labels in view need, refitted once the graph holds still. */
  let labelChosen = $state<number | null>(loadLabelWidth(untrack(() => path), localStorage))
  let labelW: number | null = null
  /** Where the graph was at the last paint, and when it last moved. */
  let paintedAnchor: Anchor = START
  let movedAt = 0
  let refitTimer: ReturnType<typeof setTimeout> | undefined

  function setLabelWidth(width: number | null) {
    labelChosen = width
    saveLabelWidth(path, width, localStorage)
    schedule()
  }
  // Dragging the column's edge, or the arrow keys on it, sets its width; Home or a double-click
  // goes back to fitting the labels.
  let labelDrag: { x: number; width: number } | null = null
  function startLabelResize(e: PointerEvent) {
    if (!columns) return
    labelDrag = { x: e.clientX, width: columns.refW }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  function labelResize(e: PointerEvent) {
    if (labelDrag) setLabelWidth(labelDrag.width + e.clientX - labelDrag.x)
  }
  function labelResizeKey(e: KeyboardEvent) {
    const step = e.key === 'ArrowLeft' ? -16 : e.key === 'ArrowRight' ? 16 : 0
    if (step && columns) setLabelWidth(columns.refW + step)
    else if (e.key === 'Home') setLabelWidth(null)
    else return
    e.preventDefault()
  }

  /** The row whose labels are all listed because someone asked, with the keyboard or a click on
   * the row's label button. Unlike the hover list, its labels are buttons. */
  let pinned = $state<{ index: number; top: number; labels: RefLabel[]; lane: string } | null>(null)
  let pinnedEl = $state<HTMLElement>()

  function togglePinned(index: number) {
    const row = cache.get(index)
    if (!row || pinned?.index === index) {
      pinned = null
      return
    }
    // The list belongs to the selected row, so it stays while the pointer or the focus is in it.
    single(index)
    const labels = refLabels(cache.refsFor(row.id), remote)
    const height = Math.min(labels.length, EXPANDED_REFS + 1) * CHIP_STEP + EXPAND_PAD * 2
    const place = Math.round(relY(index) + (heightOf(index) - CHIP_STEP) / 2 - EXPAND_PAD)
    pinned = { index, top: Math.max(0, Math.min(place, viewH - height)), labels, lane: laneVar(row.color) }
  }
  // Opening the list moves the focus into it, so the next key is on its first label.
  $effect(() => {
    if (pinned) pinnedEl?.querySelector('button')?.focus()
  })

  /** Opens one label's own menu under it: the commit's menu, for that ref alone. */
  function labelMenu(index: number, label: RefLabel, button: HTMLElement) {
    const row = cache.get(index)
    if (!row || !onContext) return
    const r = button.getBoundingClientRect()
    onContext(row, [label.ref], r.left, r.bottom + 2)
  }

  /** Most refs an expanded label shows; the commit panel and right-click menu have them all. */
  const EXPANDED_REFS = 12
  /** The row actions card's height: three 24px buttons with 2px around them. */
  const ACTIONS_H = 28
  /** A chip's height and its gap, and the padding around them, for fitting the list in view. */
  const CHIP_STEP = 26
  const EXPAND_PAD = 4
  /** Where each row in view drew its labels, for hovering over them. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const labelSpans = new Map<number, LabelSpan>()
  /** The last mouse position over the graph; scrolling moves rows under a still pointer. */
  let pointer: { x: number; y: number } | null = null
  /** The labels expanded by hovering over them. */
  let expanded = $state<{ index: number; left: number; top: number; labels: RefLabel[]; lane: string } | null>(null)
  let lastSelectedRefs = ''

  /** Expands the labels under the pointer, if it's over any, and closes them otherwise. */
  function updateExpanded() {
    const at = pointer && scroller ? within(scroller, pointer) : null
    const i = at && !drag?.active ? commitAtY(at.y) : -1
    const span = labelSpans.get(i)
    const x = at ? at.x : -1
    const row = cache.get(i)
    if (!span || !row || x < span[0] || x > span[1]) {
      if (expanded) expanded = null
      return
    }
    const labels = refLabels(cache.refsFor(row.id), remote)
    const height = Math.min(labels.length, EXPANDED_REFS + 1) * CHIP_STEP + EXPAND_PAD * 2
    const place = Math.round(relY(i) + (heightOf(i) - CHIP_STEP) / 2 - EXPAND_PAD)
    const fitted = Math.max(0, Math.min(place, viewH - height))
    if (expanded?.index === i && expanded.top === fitted) return
    expanded = { index: i, left: span[0] - EXPAND_PAD, top: fitted, labels, lane: laneVar(row.color) }
  }
  let hovered = -1
  /** The hovered row's whole subject, as the history's tooltip, when the row says it shorter:
   * a merge that says what came in, or a key drawn apart (#1204). */
  let hoveredSubject = $state('')
  // Link rules arriving can set a key apart in rows already drawn.
  $effect(() => {
    void linkStore.configs[path]
    schedule()
  })
  let frame = 0
  /** Whether the grid itself, or its row actions, has the keyboard focus. */
  let gridFocused = $state(false)
  let actionsFocused = $state(false)
  /** The row actions' card, so leaving the grid for it doesn't count as leaving. */
  let actionsEl = $state<HTMLElement>()
  /** Which row shows its actions, and where: the hovered row once the pointer has rested on it
   * a moment, else the selected row while the graph has focus, so the keyboard reaches them too. */
  let actions = $state<{ index: number; top: number; labels: number } | null>(null)
  /** The row whose SHA was just copied, so its button can say so for a moment. */
  let copied = $state(-1)
  let copiedTimer: ReturnType<typeof setTimeout> | undefined
  /** The card waits this long on a hovered row, so a pointer on its way to click a row doesn't
   * find a button under it. */
  const HOVER_DWELL = 200
  let hoverReady = -1
  let hoverPending = -1
  let hoverTimer: ReturnType<typeof setTimeout> | undefined

  function updateActions() {
    let index = -1
    if (drag?.active) {
      // Nothing while dragging.
    } else if (hovered >= 0) {
      if (hovered !== hoverPending) {
        hoverPending = hovered
        hoverReady = -1
        clearTimeout(hoverTimer)
        hoverTimer = setTimeout(() => {
          hoverReady = hoverPending
          updateActions()
        }, HOVER_DWELL)
      }
      if (hovered === hoverReady) index = hovered
    } else {
      hoverPending = -1
      hoverReady = -1
      clearTimeout(hoverTimer)
      if ((gridFocused || actionsFocused) && selected >= 0) index = selected
    }
    const y = relY(index)
    // A pinned list of labels belongs to the row that has the actions: it goes when they move on.
    if (pinned && (pinned.index !== index || compareAnchors(anchor, paintedAnchor) !== 0)) pinned = null
    const tall = index < 0 ? rowH : heightOf(index)
    if (index < 0 || !cache.get(index) || y + tall <= 0 || y >= viewH) {
      if (actions) actions = null
      return
    }
    const h = Math.min(tall, ACTIONS_H)
    const place = Math.round(y + (tall - h) / 2)
    // How many labels the row has, for its button that lists them all.
    const labels = refLabels(cache.refsFor(cache.get(index)!.id), remote).length
    if (actions?.index === index && actions.top === place && actions.labels === labels) return
    actions = { index, top: place, labels }
  }

  async function copySha(index: number) {
    const row = cache.get(index)
    if (!row) return
    let ok: unknown
    try {
      ok = await copyText(row.id)
    } catch {
      ok = false
    }
    if (ok === false) return
    copied = index
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => (copied = -1), 1500)
  }

  /** Opens the row's menu under its "more" button: the same menu as right-click. */
  function more(index: number, button: HTMLElement) {
    const row = cache.get(index)
    if (!row || !onContext) return
    const r = button.getBoundingClientRect()
    if (picks.length && has(picks, index) && onSelectionMenu) return onSelectionMenu(r.left, r.bottom + 2)
    single(index)
    onContext(row, cache.refsFor(row.id), r.left, r.bottom + 2)
  }
  /** Each row's selection, hover and search-dimming strength, eased between frames. */
  const washes = new Washes()
  /** Where each lane is on its way to, while idle lanes are squeezed into the rail (#1203). A
   * fresh one each time the rail comes back, so lanes don't glide from where they last were. */
  let laneMoves: Washes | null = null
  /** The bisect as the paint loop wants it: the range as a set. Repaints when it changes. */
  let bisectView: { terms: Record<string, string>; inQuestion: Set<string> | null; current: string; found: string; currentNote?: string; currentGlyph?: string } | null = null
  $effect(() => {
    bisectView = bisect ? { terms: bisect.terms, inQuestion: bisect.inQuestion ? new Set(bisect.inQuestion) : null, current: bisect.current, found: bisect.found, currentNote: bisect.currentNote, currentGlyph: bisect.currentGlyph } : null
    schedule()
  })
  /** A glide to a commit someone asked for, so the eye can follow it; null between glides. */
  let glide: { to: Anchor; dist: number; done: number; start: number } | null = null
  /** The row just jumped to, and when: it lands under a wash that then fades. */
  let landing: { index: number; start: number } | null = null
  /** When each commit was first painted, and last painted, so rows that arrive where someone is
   * already looking fade up. Keyed by id: a reload paints the same commits again without the
   * fade. Entries not painted for a minute are forgotten. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const painted = new Map<string, { start: number; last: number }>()
  let paintedPruned = 0
  const PAINTED_KEEP_MS = 60_000
  /** How far a row that is arriving rises, in pixels, as it fades in. */
  const ARRIVE_RISE = 4
  /** Drag state: the row pressed and where; the row under the pointer while dragging. */
  let drag: { from: number; x: number; y: number; active: boolean } | null = null
  let dropTarget = -1

  // Search state. matchSet is only used for dimming when every match fits in the result.
  let searchInput: HTMLInputElement
  let query = $state('')
  let suggestShown = $derived(suggestOpen && !!query.trim() && (!!suggested?.items?.length || !!onFindInFiles || !!onHistorySearch))
  // Rows after the text search's: Find's, the history search's, then the trailer suggestions.
  let findRows = $derived(onFindInFiles ? 1 : 0)
  let extraRows = $derived(findRows + (onHistorySearch ? 1 : 0))
  /** The history search's row, after Find's, or -1 without one. */
  let historyRow = $derived(onHistorySearch ? 1 + findRows : -1)
  let matches = $state<number[]>([])
  let matchTotal = $state(0)
  let matchSet: Set<number> | null = null
  // A filter that highlights fades every row but its own, as a search does, and marks them
  // on the ruler while nothing is being searched for.
  let rulerMatches = $derived(matches.length || !highlight ? matches : highlight)
  // The ruler's hatched foot follows the read of the trailers.
  $effect(() => {
    void trailersUnread
    untrack(schedule)
  })
  $effect(() => {
    void highlight
    void sparse
    untrack(() => {
      // Which rows match comes with the rows: they're asked for again.
      cache.invalidate()
      forgetDays()
      schedule()
    })
  })
  /** The matches that came back, which always show even when their lane is folded. */
   
  let matchRows = new Set<number>()
  let searchSeq = 0

  const cache = new RowCache(
    // The generated binding types mirror rowCache's; the cast only bridges class vs interface.
    async (start, count) => {
      const page = (await GraphRows(path, start, count)) as unknown as Page
      // A row carries its own chips, for the keys pinned to rows.
      if (page.chips) for (const row of page.rows) row.chips = page.chips[row.id]
      // And says which AI tools it had help from, when the commit says (#1366).
      if (page.help) for (const row of page.rows) row.help = page.help[row.id]
      if (page.help && Object.keys(page.help).length) sawHelp = true
      return page
    },
    () => {
      total = cache.total
      loading = cache.loading
      paused = cache.paused
      estimate = cache.estimate
      selectHeadOnce()
      schedule()
    },
    (e) => (rowError = e === null ? '' : errorText(e)),
  )

  /** The colours the canvas paints with, as last read from the page's tokens: see theme(). */
  let themeColors: Theme | null = null

  /** Reads the theme's colours again before the next frame, which is then drawn in them. */
  function repaintInTheme() {
    themeColors = null
    schedule()
  }

  /** The theme's colours for a canvas, which can't read CSS variables. Reading them makes the
   * browser work out the page's styles, and every frame used to: now they're read once and
   * kept until the theme changes (see repaintInTheme). */
  function theme(): Theme {
    if (themeColors) return themeColors
    const css = getComputedStyle(document.documentElement)
    const token = (name: string) => css.getPropertyValue(name).trim()
    setLaneColors(Array.from({ length: LANE_COUNT }, (_, i) => token(`--lane-${i}`)))
    // The handwritten note takes the theme's hand: its font, size and tilt (#1145, #1148).
    setHandFont(token('--font-hand'), Number(token('--motif-hand-scale') || 1), Number(token('--motif-hand-turn') || 1))
    return (themeColors = {
      bg: token('--paper'),
      stripe: ['', 'none'].includes(token('--graph-stripe')) ? undefined : token('--graph-stripe'),
      fg: token('--ink'),
      soft: token('--ink-soft'),
      muted: token('--ink-mute'),
      faint: token('--ink-faint'),
      deep: token('--paper-deep'),
      selected: token('--selected'),
      hover: token('--wash-hover'),
      tag: token('--lane-4'),
      good: token('--success'),
      bad: token('--danger'),
      warn: token('--warning'),
      kinds: Object.fromEntries(Object.entries(KINDS).map(([k, info]) => [k, token(info.token)])),
      link: token('--link'),
      teal: token('--accent-a'),
      note: token('--accent-c'),
      plum: token('--accent-b'),
      edge: token('--paper-edge'),
      pickedOutline: parseFloat(token('--motif-picked-outline')) || 0,
    })
  }

  // The commits with a git note, in any notes ref: one listing when the repository opens and
  // after every reload, since a notes ref changing reloads the graph. A plain set on purpose:
  // the canvas repaints through schedule(), not reactivity.
  let noted = new Set<string>()
  /** Notes read for the hover card, by commit, until the next listing. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const noteTexts = new Map<string, { ref: string; text: string }[]>()
  async function loadNoted() {
    // The marks are decoration: without an answer there are just none.
    const ids = await NotedCommits(path).catch(() => [])
    noted = new Set(ids ?? [])
    noteTexts.clear()
    schedule()
  }

  /** The note mark under the pointer, with its commit's notes once they're read. */
  let noteCard = $state<{ index: number; id: string; top: number; right: number; notes: { ref: string; text: string }[] | null } | null>(null)

  /** Whether a point in the graph is on the row's note mark. */
  function onNoteMark(i: number, x: number): boolean {
    const row = cache.get(i)
    if (!row || !columns || !noted.has(row.id)) return false
    const [from, to] = noteMarkSpan(columns)
    return x >= from && x <= to
  }

  /** Whether a page has had a commit that says a tool helped, and so a help mark (#1370). */
  let sawHelp = $state(false)
  /** The note the first time a repository shows a help mark: once, until it's answered. */
  let helpNoteAnswered = $state(false)
  const helpNote = $derived(prefs.helpMarks && sawHelp && !helpNoteAnswered && helpNoteDue(path, localStorage))
  let helpNoteError = $state('')

  function answerNote() {
    answerHelpNote(path, localStorage)
    helpNoteAnswered = true
  }

  async function hideHelpMarks() {
    try {
      await prefs.setHelpMarks(false)
      answerNote()
    } catch (e) {
      helpNoteError = `The marks couldn’t be hidden: ${e instanceof Error ? e.message : String(e)}`
    }
  }

  /** What the help mark under a point in the graph says, or "" off it (#1366). Settings can
   * hide the marks (#1370). */
  function helpAt(i: number, x: number): string {
    const row = cache.get(i)
    if (!prefs.helpMarks || !row?.help?.length || !columns) return ''
    const [from, to] = helpMarkSpan(columns)
    return x >= from && x <= to ? helpTitle(row.help) : ''
  }

  /** Where commit i's row writes its author, across the view; null when the row doesn't. */
  function authorAcross(i: number): [from: number, to: number, top: number, bottom: number] | null {
    const row = cache.get(i)
    const ctx = canvas?.getContext('2d')
    if (!row || !columns || !ctx) return null
    const at = authorSpan(ctx, row, columns, isFollower(i))
    return at && [at.x0, at.x1, at.y0, at.y1]
  }

  /** Whether a point in the view is on commit i's author. */
  function onAuthorText(i: number, x: number, y: number): boolean {
    const at = onAuthor ? authorAcross(i) : null
    if (!at) return false
    const top = relY(i)
    return x >= at[0] && x <= at[1] && y >= top + at[2] && y <= top + at[3]
  }

  /** Asks for the card about commit i's author, under its row: where the name is written,
   * or where the row's text starts when it has none. */
  function askAuthor(i: number) {
    const row = cache.get(i)
    if (!row || !onAuthor || !columns) return
    const rect = scroller.getBoundingClientRect()
    const z = zoomOf(scroller)
    const top = Math.min(Math.max(relY(i), 0), rect.height / z - 8)
    const bottom = Math.min(top + heightOf(i), rect.height / z)
    onAuthor(row, rect.left + (authorAcross(i)?.[0] ?? columns.textX) * z, rect.top + bottom * z + 2, rect.top + top * z)
  }

  /** Whether the pointer is on an author, which takes a click. */
  let hoveredAuthor = false

  // The chips of pinned trailer keys, as last painted: by commit, where each was drawn. A
  // click on one puts its value in the smart filter.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const chipSpans = new Map<number, ChipSpan[]>()

  // What each commit the history search found did with its text (#982), by commit: asked for
  // the rows as they're drawn, a few at a time, and kept for the search `history.key` names.
  // A commit with no answer (not found yet, or a merge, whose diff isn't read) is noted with
  // how far the search had got, `history.found`, and asked again once it has got further.
  // Plain maps on purpose: drawing reads them, and asks again with schedule().
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  let changes = new Map<string, ChangeMark>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  let unanswered = new Map<string, number>()
  let changesKey = ''
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const changesWanted = new Set<string>()
  let changesTimer: ReturnType<typeof setTimeout> | undefined
  /** Where each row's change mark was last painted, and what it says in full. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const changeSpans = new Map<number, { x0: number; x1: number; y0: number; y1: number; says: string }>()
  /** The tooltip of the change mark the pointer is on, or "". */
  let hoveredChange = ''
  /** The hover text of the help mark under the pointer, or "". */
  let hoveredHelp = ''

  /** Commit id's mark, if it's known; asks for it if it isn't. */
  function changeFor(id: string): ChangeMark | undefined {
    if (!history) return undefined
    if (history.key !== changesKey) {
      changes = new Map()
      unanswered = new Map()
      changesKey = history.key
      changesWanted.clear()
    }
    const got = changes.get(id)
    if (!got && !changesWanted.has(id) && unanswered.get(id) !== (history.found ?? -1)) {
      changesWanted.add(id)
      changesTimer ??= setTimeout(() => void askChanges(), 60)
    }
    return got
  }

  async function askChanges() {
    changesTimer = undefined
    const key = changesKey
    const text = history?.options.text ?? ''
    const at = history?.found ?? -1
    const ids = [...changesWanted]
    if (!ids.length || !history) return
    const got = (await HistoryChanges(path, ids).catch(() => null)) as Record<string, HistoryChange[]> | null
    if (key !== changesKey) return
    for (const id of ids) {
      changesWanted.delete(id)
      // A call that failed isn't an answer: the commits are asked about again when next drawn.
      if (!got) continue
      const mark = changeMark(got[id], text)
      if (mark) changes.set(id, mark)
      else unanswered.set(id, at)
    }
    schedule()
  }

  /** The change mark of row i at a point in the view, if one was drawn there. */
  function changeAt(i: number, x: number, y: number) {
    const s = changeSpans.get(i)
    return s && x >= s.x0 && x <= s.x1 && y >= s.y0 && y <= s.y1 ? s : undefined
  }
  /** The chip the pointer is on, as chipId names it, or "". */
  let hoveredChip = ''
  const chipPicked = (chip: { key: string; value: string }) => filterPicks.some((p) => p.key === chip.key && p.value === chip.value)
  /** The pinned keys by ID, in the order of Compact's columns. */
  let pinKeys = $derived(pins.map((p) => p.key))
  // A key pinned or unpinned moves the columns.
  $effect(() => {
    void pins
    untrack(schedule)
  })
  /** The selected commit's value for a pinned key, which its column's heading filters to. */
  const selectedChip = (key: string) => cache.get(selected)?.chips?.find((c) => c.key === key)
  /** The chip of commit i at a point in the view, if it's one that takes a click. */
  function chipAt(i: number, x: number, y: number) {
    if (!onFilterPick) return undefined
    return chipSpans.get(i)?.find((s) => s.chip && x >= s.x0 && x <= s.x1 && y >= s.y0 && y <= s.y1)?.chip
  }
  // A chip is filled while its value is in the filter.
  $effect(() => {
    void filterPicks
    untrack(schedule)
  })
  // Settings shows or hides the help marks (#1370).
  $effect(() => {
    void prefs.helpMarks
    untrack(schedule)
  })
  // A history search started, changed or taken out, or found more: the marks are another
  // search's, or none, or commits without one yet may have one now.
  $effect(() => {
    void history?.key
    void history?.found
    untrack(schedule)
  })
  // The backend says when the chips may have changed: a key pinned or unpinned, or trailers read.
  $effect(() =>
    onBackend('trailers:rows', (p) => {
      if (p !== path) return
      cache.invalidate()
      schedule()
    }),
  )

  /** Shows the notes of the commit whose mark the pointer is on, and hides them otherwise. */
  function updateNoteCard() {
    const at = pointer && scroller ? within(scroller, pointer) : null
    const i = at && !drag?.active ? commitAtY(at.y) : -1
    const x = at ? at.x : -1
    const row = cache.get(i)
    if (!row || !columns || !onNoteMark(i, x)) {
      if (noteCard) noteCard = null
      return
    }
    const place = Math.round(relY(i) + heightOf(i))
    if (noteCard?.id === row.id && noteCard.top === place) return
    const id = row.id
    noteCard = { index: i, id, top: place, right: Math.round(columns.width - noteMarkSpan(columns)[1]) + RULER_W, notes: noteTexts.get(id) ?? null }
    if (noteTexts.has(id)) return
    void CommitNotes(path, id)
      .catch(() => [])
      .then((notes) => {
        noteTexts.set(id, notes ?? [])
        if (noteCard?.id === id) noteCard = { ...noteCard, notes: notes ?? [] }
      })
  }

  // Signature status of rows that have been on screen, fetched a screen at a time. Plain
  // collections on purpose: the canvas repaints through schedule(), not reactivity.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const sigs = new Map<string, string>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const sigWanted = new Set<string>()
  let sigTimer: ReturnType<typeof setTimeout> | undefined
  function wantSignature(id: string) {
    if (sigs.has(id) || sigWanted.has(id)) return
    sigWanted.add(id)
    clearTimeout(sigTimer)
    sigTimer = setTimeout(fetchSignatures, 150)
  }
  async function fetchSignatures() {
    const ids = [...sigWanted]
    sigWanted.clear()
    for (const id of ids) sigs.set(id, '') // asked; don't ask again
    // Signature marks are decoration: a failure just means no mark.
    const checks = await CommitSignatures(path, ids).catch(() => [])
    let signed = false
    for (const c of checks ?? []) {
      sigs.set(c.id, c.status)
      signed ||= c.status !== 'none'
    }
    if (signed) schedule()
  }

  /** The graph's zoom for the interface text size (#1116), or none at the default. */
  // The graph's words are drawn in the chosen interface font (#1118), or the theme's (#1148),
  // drawn again when either changes.
  const interfaceFont = $derived(leading('ui', prefs.uiFont || uiThemeOf(prefs.uiTheme).font))
  $effect(() => {
    setInterfaceFont(interfaceFont)
    untrack(() => schedule())
  })
  const graphZoom = $derived(prefs.textScale === 1 ? undefined : prefs.textScale)
  // A new size lays the rows out again, and they're drawn at the new scale.
  $effect(() => {
    void graphZoom
    untrack(() => schedule())
  })
  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw)
  }

  // An experimental view repaints from the same nudges the canvas does, a frame later.
  let nudged = false
  function nudge() {
    if (nudged) return
    nudged = true
    requestAnimationFrame(() => {
      nudged = false
      rowsTick++
    })
  }

  function draw() {
    frame = 0
    if (!rowsView) nudge()
    if (!canvas || !scroller) return
    const frameAt = performance.now()
    if (coasting) {
      // A wheel notch, eased: a share of what's left each frame, and the last few px at once.
      const step = Math.abs(coasting) < 3 ? coasting : coasting * COAST
      const before = anchor
      anchor = clampToEnd(slots, moveBy(slots, anchor, step), scroller.clientHeight)
      // At either end there's nowhere left to go.
      coasting = compareAnchors(anchor, before) === 0 ? 0 : coasting - step
      placeScroller()
      if (coasting) schedule()
    }
    if (glide) {
      // On the way to a commit: ease the view toward it, and keep painting until it's there.
      const p = Math.min(1, (frameAt - glide.start) / DUR.enter)
      const want = glide.dist * easeInk(p)
      anchor = p >= 1 ? glide.to : clampToEnd(slots, moveBy(slots, anchor, want - glide.done), scroller.clientHeight)
      glide.done = want
      placeScroller()
      if (p >= 1) glide = null
      else schedule()
    }
    const dpr = (window.devicePixelRatio || 1) * zoomOf(scroller)
    // The rows stop where the ruler begins.
    const w = Math.max(0, scroller.clientWidth - RULER_W)
    const h = scroller.clientHeight
    // Hidden while a file is open. Coming back resizes it, which draws it again.
    if (!w || !h) return
    if (h !== viewH) viewH = h
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      canvas.style.width = `${w}px`
      canvas.style.height = `${h}px`
    }
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)

    // The view can have grown since the anchor was set: the last row still sits at the bottom.
    anchor = clampToEnd(slots, anchor, h)
    if (compareAnchors(anchor, paintedAnchor) !== 0) movedAt = frameAt
    viewRows = layout(slots, anchor, h)
    /** Where each commit in view is drawn, by commit. */
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const rowTops = new Map<number, number>()
    let first = -1
    let last = 0
    let leadAt: number | null = null
    let tailAt: number | null = null
    for (const r of viewRows) {
      if (r.kind === 'lead') leadAt = Math.round(r.y)
      if (r.kind === 'tail') tailAt = Math.round(r.y)
      if (r.kind !== 'commit') continue
      const i = commitOf(r.slot)
      rowTops.set(i, r.y)
      if (first < 0) first = i
      last = i + 1
    }
    if (first < 0) first = last = Math.max(0, Math.min(span, commitOf(anchor.index)))
    if (lead || tail) {
      if (leadAt !== leadY) leadY = leadAt
      if (w !== leadWidth) leadWidth = w
    }
    if (tailAt !== tailY) tailY = tailAt
    cache.ensure(first - OVERSCAN, last + OVERSCAN)

    let minCol = Infinity
    let maxCol = 0
    for (let i = first; i < last; i++) {
      const row = cache.get(i)
      if (!row) continue
      widest = Math.max(widest, row.width)
      minCol = Math.min(minCol, row.col)
      maxCol = Math.max(maxCol, row.col)
    }
    const m = METRICS[density]
    // The label column fits the labels in view, once the graph has held still for a moment.
    ctx.font = LABEL_FONT
    ctx.letterSpacing = '0px'
    let need = 0
    for (let i = first; i < last; i++) {
      const row = cache.get(i)
      if (row) need = Math.max(need, labelColumnNeed(ctx, cache.refsFor(row.id), remote))
    }
    const settled = !glide && frameAt - movedAt >= REFIT_AFTER_MS
    labelW = nextLabelWidth(labelW, labelChosen, need, settled)
    if (!settled) {
      clearTimeout(refitTimer)
      refitTimer = setTimeout(schedule, REFIT_AFTER_MS)
    }
    const graphMax = (w - refColumnWidth(w, labelW)) * MAX_GRAPH_SHARE
    let graphW = graphWidth(widest, graphMax, m)
    // A history wider than the column scrolls its lanes so the nodes in view stay visible.
    const sel = cache.get(selected)
    // Lanes with no commit near the screen squeeze into a rail at the graph's right edge
    // (#1203), when that makes the lanes fit; each eases to its new place.
    const near: (Row | undefined)[] = []
    for (let i = Math.max(0, first - RAIL_MARGIN); i < last + RAIL_MARGIN; i++) near.push(cache.get(i))
    const squeeze = squeezeLanes(near, m, sel ? [sel.col] : [])
    const squeezed = !!squeeze && squeeze.width <= graphMax
    if (squeezed) {
      laneMoves ??= new Washes()
      // Like widest, it only grows: the message column doesn't move while scrolling.
      railW = Math.max(railW, squeeze.width)
      graphW = laneMoves.value('width', railW, frameAt)
    } else laneMoves = null
    const selectedRefs = sel ? cache.refsFor(sel.id) : []
    const selectedKey = sel ? `${sel.id} ${remote} ${selectedRefs.map((r) => r.name).join(' ')}` : ''
    if (selectedKey !== lastSelectedRefs) {
      lastSelectedRefs = selectedKey
      onSelectedRefs?.(refLabels(selectedRefs, remote))
    }
    const firstLane = squeezed || minCol === Infinity ? 0 : laneWindow(minCol, maxCol, sel && selected >= first && selected < last ? sel.col : null, laneCapacity(graphW, m))
    const lay = layoutColumns(w, graphW, density, firstLane, remote, labelW, pins.length)
    if (squeezed && laneMoves) {
      const moves = laneMoves
      const rail = squeeze.width - m.pad - m.laneW / 2
      lay.lane = (c) => moves.value(`L${c}`, squeeze.x.get(c) ?? rail, frameAt)
      lay.lanes = squeeze.lanes
    }
    if (!columns || columns.width !== lay.width || columns.graphW !== lay.graphW || columns.density !== lay.density || columns.refW !== lay.refW || laneAt(columns, 0) !== laneAt(lay, 0)) {
      columns = lay
    }
    const th = theme()
    const now = Date.now() / 1000
    labelSpans.clear()
    chipSpans.clear()
    changeSpans.clear()
    const still = reducedMotion()
    const linker = linkStore.linker(path)
    /** The hovered row's own subject, when the row says something else (#1204). */
    let title = ''
    let arrivals = 0
    for (let i = first; i < last; i++) {
      const row = cache.get(i)
      const y = rowTops.get(i)
      if (!row || y === undefined) continue
      wantSignature(row.id)
      // A commit painted for the first time fades up over --dur-move, the first six of a frame
      // 40ms apart, the way every list in the app arrives.
      let seen = painted.get(row.id)
      if (!seen) {
        seen = { start: frameAt + stagger(arrivals++), last: frameAt }
        painted.set(row.id, seen)
      }
      seen.last = frameAt
      const arrive = still ? 1 : Math.min(1, Math.max(0, (frameAt - seen.start) / DUR.move))
      const arriving = arrive < 1
      if (arriving) {
        schedule()
        const e = easeInk(arrive)
        ctx.save()
        ctx.globalAlpha = e
        ctx.translate(0, (1 - e) * ARRIVE_RISE)
      }
      // The drop target is highlighted like a selection while dragging. Each strength eases
      // toward where it should be, so a selection arrives rather than appears.
      const sel = washes.value(`s${i}`, i === selected || i === dropTarget ? 1 : picks.length && has(picks, i) ? PICKED : 0, frameAt)
      const hov = washes.value(`h${i}`, i === hovered ? 1 : 0, frameAt)
      // During a bisect a commit wears its answer, and fades once it's out of the running.
      const place = bisectView ? bisectRow(row.id, bisectView, { bad: th.bad }) : null
      const dim = washes.value(`d${i}`, (matchSet && !matchSet.has(i)) || (highlight && !cache.get(i)?.match) || place?.faded ? 1 : 0, frameAt)
      const isNoted = noted.has(row.id)
      const isArrived = arrived.has(row.id)
      const helped = prefs.helpMarks && !!row.help?.length
      const follows = isFollower(i)
      const spans: ChipSpan[] | undefined = row.chips?.length ? [] : undefined
      // A commit the history search found says what it did with the text: every row under
      // Only these, and the ones in ink under Highlight.
      const change = history && (sparse || row.match) ? changeFor(row.id) : undefined
      // What the subject says: a merge what came in, and a ticket key apart (#1204).
      const said = saySubject(row, linker)
      const extra =
        isNoted || helped || isArrived || follows || sparse || spans || change
          ? { ...place?.extra, said, noted: isNoted, helped, arrived: isArrived, follower: follows, sparse, chips: row.chips, pinKeys, chipPicked, chipHover: hoveredChip, chipSpans: spans, change }
          : { ...place?.extra, said }
      if (i === hovered && (said.key || said.text !== row.subject)) title = row.subject
      if (spans) chipSpans.set(i, spans)
      const span = drawRow(ctx, row, cache.refsFor(row.id), y, lay, th, sel, hov, dim, now, sealOf(sigs.get(row.id)), { prev: cache.get(i - 1), prev2: cache.get(i - 2), next: cache.get(i + 1) }, extra)
      if (arriving) ctx.restore()
      if (span) labelSpans.set(i, span)
      if (change && extra?.changeSpan) changeSpans.set(i, { ...extra.changeSpan, says: change.says })
    }
    // Each fold's line, above the newest commit it holds.
    for (const r of viewRows) {
      if (r.kind !== 'fold') continue
      const i = commitOf(r.slot)
      const fold = foldOf(i)
      const below = cache.get(i)
      if (!fold || !below) continue
      const label = foldLabel(fold.count, kindInfo(fold.kind)?.label ?? fold.kind)
      drawFoldLine(ctx, { label, last: fold.last, open: openFolds.has(fold.key), hovered: hoveredFold === fold.key ? 1 : 0 }, r.y, lay, th, below, { prev: cache.get(i - 1), next: cache.get(i + 1) })
    }
    // The day lines: each in its place above its day's first commit, and the day of whatever
    // is at the top of the view pinned there, until the next day's line pushes it out.
    let nextStuck = 0
    if (density !== 'compact') {
      for (const r of viewRows) {
        if (r.kind !== 'day') continue
        const i = commitOf(r.slot)
        const line = dayLineOf(i, now)
        const below = cache.get(i)
        if (line && below) drawDayLine(ctx, line, r.y, lay, th, below, { prev: cache.get(i - 1), next: cache.get(i + 1) })
      }
      const topRow = viewRows.find((r) => r.kind !== 'lead' || r.y + r.h > 0)
      if (topRow && topRow.kind !== 'lead' && !(topRow.kind === 'day' && topRow.y >= 0)) {
        const at = commitOf(topRow.slot)
        const start = topRow.kind === 'day' ? at : dayStartOf(at)
        const line = start >= 0 ? dayLineOf(start, now, true) : null
        if (line) {
          // The next day's line, arriving at the top, pushes this one up and out.
          const next = viewRows.find((r) => r.kind === 'day' && commitOf(r.slot) > start && r.y > 0)
          const y = next && next.y < DAY_H ? next.y - DAY_H : 0
          drawDayLine(ctx, line, y, lay, th)
          nextStuck = y + DAY_H
        }
      }
    }
    stuckH = nextStuck
    if (landing) {
      // The row just jumped to: a second wash over its selection, held then fading, so the eye
      // finds it and is then left alone.
      const t = (frameAt - landing.start) / (DUR.enter * 2)
      if (t >= 1) landing = null
      else {
        ctx.save()
        ctx.globalAlpha = landWash(t)
        ctx.fillStyle = th.selected
        ctx.fillRect(0, relY(landing.index), w, heightOf(landing.index))
        ctx.restore()
        schedule()
      }
    }
    if (frameAt - paintedPruned > PAINTED_KEEP_MS) {
      paintedPruned = frameAt
      for (const [id, p] of painted) if (frameAt - p.last > PAINTED_KEEP_MS) painted.delete(id)
    }
    washes.prune((key) => {
      const i = Number(key.slice(1))
      return i >= first - OVERSCAN && i < last + OVERSCAN
    })
    if (title !== hoveredSubject) hoveredSubject = title
    if (washes.busy(frameAt) || laneMoves?.busy(frameAt)) schedule()
    updateExpanded()
    updateNoteCard()
    updateActions()
    // The way back to the checked-out commit shows while that commit is out of view, once the
    // graph has held still, so it doesn't flicker past during a drag.
    // Under a filter the checked-out commit may not be in the graph at all: the way back says so.
    const out = sparse && headLooked && headRow < 0 && !!tips?.headCommit && !loading
    const away = out ? ('out' as const) : headRow >= 0 && tips ? headAway(relY(headRow), heightOf(headRow), 0, h) : null
    if (!away) unseen = 0
    const wanted = away && (settled || goHead) ? { dir: away, label: headLabel(tips!.head, tips!.headCommit), count: unseen } : null
    if (wanted?.dir !== goHead?.dir || wanted?.label !== goHead?.label || wanted?.count !== goHead?.count) goHead = wanted
    drawRuler(h, th)
    paintedAnchor = anchor
    // Lanes scrolled out on the left fade in from the edge, so the cut doesn't look like the end.
    if (firstLane > 0) {
      const fade = ctx.createLinearGradient(lay.refW, 0, lay.refW + m.pad + m.laneW, 0)
      fade.addColorStop(0, th.bg)
      fade.addColorStop(1, 'transparent')
      ctx.fillStyle = fade
      ctx.fillRect(lay.refW, 0, m.pad + m.laneW, h)
    }
  }

  function rowAt(e: MouseEvent): number {
    const i = commitAtY(within(scroller, e).y)
    return i >= 0 && i < span ? i : -1
  }

  /** The refs on a commit, for its menu. */
  /** Shows the newest commits: a filter that changes which commits there are starts from the top,
   * as a focus does. */
  export function top() {
    toStart()
    schedule()
  }

  export function refsOf(id: string): Ref[] {
    return cache.refsFor(id)
  }

  /** Searches the graph for q and moves to the first match, e.g. a trailer from the
   * commit panel. */
  export async function search(q: string) {
    query = q
    await runSearch()
    jump(1)
  }

  /** The selected row, or -1 when no row is: as when a filter hides the selected commit. */
  export function selectedRow(): number {
    return selected
  }

  /** Scrolls to and selects row i (e.g. when a branch is picked in the sidebar). */
  export function reveal(i: number) {
    if (i < 0) return
    // Center it rather than pinning it to an edge. Either way the row lands under a wash that
    // fades.
    glideTo(i, 0.5)
    landing = reducedMotion() ? null : { index: i, start: performance.now() }
    single(i)
    scroller.focus()
  }

  /** Moves the view so row i sits `share` of the way down it. Within three screens the view
   * glides there, so the eye can follow; further, or with reduced motion, it cuts. */
  function glideTo(i: number, share: number) {
    const height = viewHeight()
    const to = clampToEnd(slots, anchorFor(slots, slotOf(i), height, share), height)
    const dist = distance(slots, anchor, to, height * 3)
    if (!reducedMotion() && dist !== null && Math.abs(dist) > 1) {
      glide = { to, dist, done: 0, start: performance.now() }
      schedule()
    } else {
      glide = null
      setAnchor(to)
    }
  }

  /**
   * Initial selection: the top row until the checked-out commit is known, then that commit.
   * Refs load alongside history, so HEAD's label can arrive after the first rows; until the
   * user picks something themselves, keep trying to move to HEAD.
   */
  let autoSelect: 'none' | 'fallback' | 'done' = 'none'

  function selectHeadOnce() {
    if (autoSelect === 'done' || !cache.get(0)) return
    for (let i = 0; i < 200 && cache.get(i); i++) {
      if (cache.refsFor(cache.get(i)!.id).some((r) => r.head)) {
        autoSelect = 'done'
        if (i !== selected) select(i, true)
        return
      }
    }
    if (autoSelect === 'none') {
      autoSelect = 'fallback'
      select(0, true)
    }
  }

  /** What CommitRow answers for a commit that isn't in the graph because the graph holds
   * only what a smart filter keeps. Any other answer below 0 means it isn't in the history. */
  const FILTERED_OUT = -2

  /** The commit selected before a reload, so the selection follows it to its new row. */
  let selectedId = ''
  /** The commit that was selected when a smart filter took its row away, or "". */
  let hiddenId = ''

  /** Keeps the selection on its commit after a reload. A new focus starts from its top. With
   * `moving`, the view is on its way to a branch that moved, so the selection is kept without
   * scrolling to it. Returns whether the selected commit is gone (amended or rebased away); when
   * moving, that's left for the caller, who selects the branch's new tip instead. `asks` is
   * how many more times it may ask where the commit is, when what arrives at that row turns
   * out to be another commit. */
  async function followSelection(moving = false, asks = 3): Promise<boolean> {
    const refocused = await loadFocus()
    if (refocused) toStart()
    if (selected < 0 && !hiddenId) return false
    const id = hiddenId || selectedId
    const row = refocused ? 0 : id ? await CommitRow(path, id).catch(() => -1) : -1
    // The selection moved while that was being asked, to HEAD or by the person: it stands.
    if ((hiddenId || selectedId) !== id) return false
    if (row < 0 && moving) return true
    if (row === FILTERED_OUT && id) {
      // A filter took the selected commit out of the graph. It's still the one the panel
      // beside the graph shows: no row is marked, and it's selected again when it's back.
      // The backend says so of the graph it looked in. Which mode the filter is in doesn't:
      // just after a switch to Highlight, the rows are still the ones Only these left, and
      // the commit would be taken for one that's gone, and its old place selected (#881).
      hiddenId = id
      selected = -1
      autoSelect = 'done'
      schedule()
      return true
    }
    // A commit a filter hid is remembered until its row is selected: what arrives there may
    // yet be another commit.
    if (row < 0) hiddenId = ''
    // If the commit is gone (e.g. amended), stay on the same position but refresh details.
    // One a filter took out isn't followed: the view stays where the filter put it.
    selectWhenLoaded(row >= 0 ? row : selected, moving, row >= 0 ? id : '', () => {
      if (asks > 0) void followSelection(moving, asks - 1)
    })
    return row < 0
  }

  /** Selects a row once it has loaded, giving up after ~5s (e.g. the graph got shorter) or as
   * soon as the selection changes some other way. `want` is the commit that was said to be at
   * that row. Where a commit is and the row that's there are asked for one after the other,
   * and a reload can swap the graph for another in between: the row that arrives is then
   * some other commit's. It isn't selected, and `mistaken` is told a moment later, when the
   * rows may have caught up. */
  function selectWhenLoaded(target: number, keepView: boolean, want = '', mistaken?: () => void) {
    const id = selectedId
    cache.ensure(target, target + 1)
    let frames = 300
    const wait = () => {
      if (selectedId !== id) return
      const row = cache.get(target)
      if (row && want && row.id !== want) {
        setTimeout(() => {
          if (selectedId === id) mistaken?.()
        }, 200)
      } else if (row) select(target, true, keepView)
      else if (frames-- > 0) requestAnimationFrame(wait)
    }
    wait()
  }

  /** Whether the person has picked a commit themselves, as against the selection the graph
   * starts with. */
  let chosen = false
  /** When the selected commit was made, for telling when the selection moves into another day. */
  let selectedTime = 0

  function select(i: number, auto = false, keepView = false) {
    if (!auto) {
      autoSelect = 'done'
      chosen = true
      // The marks on what just arrived last until the person moves on.
      if (arrived.size) arrived = new Set()
    }
    selected = Math.max(0, Math.min(span - 1, i))
    hiddenId = ''
    // Keep the selection in view, unless a glide is already on its way there.
    const y = relY(selected)
    // The first selection can land before the first draw has measured the view.
    const height = viewHeight()
    const slot = slotOf(selected)
    // In the timeline the day line pinned at the top covers that much of the view.
    const inset = density === 'compact' ? 0 : DAY_H
    if (glide || keepView) {
      // Nothing: a glide is centring it, or the view is going somewhere else on purpose.
    } else if (y < inset) {
      // The first commit brings the lead row back with it.
      if (selected === 0) toStart()
      else setAnchor(anchorFor(slots, slot, height, height ? inset / height : 0))
    } else if (y + ownHeight(slots, slot) > height) setAnchor(anchorForBottom(slots, slot, height))
    const row = cache.get(selected)
    // Moving the selection into another day says which, as a heading would.
    if (!auto && row && density !== 'compact' && selectedTime && !sameDay(selectedTime, row.authorTime)) {
      const start = dayStartOf(selected)
      const info = start >= 0 ? dayInfoOf(start) : null
      const now = Date.now() / 1000
      announce = dayLineSpoken(row.authorTime, now) + (info ? `, ${dayCountLabel(info.commits, info.people, info.complete, dayFilter(row.authorTime, info.matches))}` : '')
    }
    if (row) selectedTime = row.authorTime
    selectedId = row?.id ?? ''
    onSelect?.(row, auto)
    // A row far from anything loaded, such as the last after End, isn't there to report yet:
    // say which commit it is once it arrives.
    if (!row) selectWhenLoaded(selected, true)
    schedule()
  }

  // Typing searches once it pauses: a trailer search reads every commit message.
  let searchTimer: ReturnType<typeof setTimeout> | undefined
  let searchPending = false
  function searchSoon() {
    clearTimeout(searchTimer)
    searchPending = true
    searchTimer = setTimeout(() => void runSearch(), 300)
  }

  async function runSearch() {
    clearTimeout(searchTimer)
    searchPending = false
    const seq = ++searchSeq
    const q = query
    if (!q.trim()) {
      matches = []
      matchTotal = 0
      matchSet = null
      matchRows = new Set()
      schedule()
      return
    }
    const res = await session.run(() => SearchGraph(path, q))
    if (!res || seq !== searchSeq) return
    const rows = res.rows ?? []
    matches = rows
    matchTotal = res.total
    matchSet = res.total === rows.length ? new Set(rows) : null
    matchRows = new Set(rows)
    schedule()
  }

  /** Searches for the selected commit's author, which dims everyone else's commits. */
  function searchAuthor() {
    const author = cache.get(selected)?.author
    if (!author) return
    query = author
    void runSearch()
  }

  /** Moves to the next (or previous) match relative to the selection. */
  function jump(dir: 1 | -1) {
    if (matches.length === 0) return
    const next =
      dir === 1
        ? (matches.find((m) => m > selected) ?? matches[0])
        : (matches.findLast((m) => m < selected) ?? matches[matches.length - 1])
    // Showing the match takes the focus to the graph and straight back: the list of
    // suggestions stays up through that.
    keepSuggestions = true
    reveal(next)
    void focusSearch().finally(() => (keepSuggestions = false))
  }

  function onSearchKey(e: KeyboardEvent) {
    const items = suggestShown ? (suggested?.items ?? []) : []
    // Find's and the history search's rows, when they're offered, come before the suggestions.
    const extra = suggestShown ? extraRows : 0
    const rows = items.length + 1 + extra
    if (e.key === 'Enter') {
      e.preventDefault()
      if (extra && findRows && suggestAt === 1) return findInFiles()
      if (extra && suggestAt === historyRow) return historySearch()
      // On a suggestion, Enter picks it.
      const item = items[suggestAt - 1 - extra]
      if (suggestAt > extra && item) return pickSuggestion(item)
      const dir = e.shiftKey ? -1 : 1
      // Enter right after typing waits for that search rather than using the last one.
      if (searchPending) void runSearch().then(() => jump(dir))
      else jump(dir)
    } else if (e.key === 'Escape') {
      // The first Escape leaves the list, the next the search.
      if (suggestAt > 0) {
        e.preventDefault()
        suggestAt = 0
      } else closeSearch()
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && rows > 1) {
      e.preventDefault()
      suggestAt = stepRow(suggestAt, e.key === 'ArrowDown' ? 1 : -1, rows)
    } else if (e.key === 'Tab' && !e.shiftKey && items.length) {
      // Tab completes with the row the keys are on, or the first one offered.
      e.preventDefault()
      completeWith(items[Math.max(0, suggestAt - 1 - extra)])
    } else if (e.key === 'Backspace' && !query && onFilterDrop) {
      e.preventDefault()
      onFilterDrop()
    }
  }

  provideCommands(() => [
    ...(chipShown ? [{ id: 'graph.stopFocus', group: 'View', title: `Stop focusing on ${focusPath && focus ? `${focusLabel}, in ${focusPath}` : focusPath || focusLabel}`, run: stopFocusing }] : []),
    {
      id: 'graph.search',
      group: 'View',
      title: 'Search commits',
      keywords: 'find message author sha history',
      shortcut: 'Mod+F',
      whenTyping: true,
      run: () => void focusSearch(),
    },
    {
      id: 'graph.goHead',
      group: 'View',
      title: 'Go to the checked-out commit',
      keywords: 'head current branch where am i top here',
      shortcut: 'Alt+Home',
      run: goToHead,
    },
  ])

  let currentMatch = $derived(matches.indexOf(selected))

  function onKey(e: KeyboardEvent) {
    const page = Math.max(1, Math.floor(scroller.clientHeight / rowH) - 1)
    const moves: Record<string, number> = {
      ArrowDown: 1,
      ArrowUp: -1,
      PageDown: page,
      PageUp: -page,
      Home: -Infinity,
      End: Infinity,
    }
    if (e.key in moves) {
      e.preventDefault()
      const d = moves[e.key]
      // Rows that aren't commits, or that are folded away, are stepped over.
      const to = d === -Infinity ? 0 : d === Infinity ? span - 1 : selected < 0 ? 0 : stepCommits(selected, d)
      // Shift with an arrow or a page grows or shrinks a selection from the last row clicked.
      // Not with Home and End: the far end of a long history isn't read yet.
      if (e.shiftKey && Number.isFinite(d) && selected >= 0) {
        const from = pivot >= 0 ? pivot : selected
        setPicks(shownBetween(from, to))
        pivot = from
        select(to)
      } else single(to)
    } else if (e.key === 'Escape' && picks.length) {
      // Back to one commit: the one last clicked.
      e.preventDefault()
      e.stopPropagation()
      single(selected)
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      // On a commit in a fold: Right opens the fold, Left closes it.
      const fold = selected >= 0 ? foldOf(selected) : null
      if (!fold) return
      e.preventDefault()
      toggleFold(fold, e.key === 'ArrowRight')
    } else if (e.key === 'Enter' && selected >= 0 && onAuthor && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Enter on a commit opens the card about its author: what a click on the name does.
      e.preventDefault()
      askAuthor(selected)
    }
  }

  // The canvas holds painted colours, so a theme change needs a repaint.
  $effect(() => {
    void colorTheme.resolved
    repaintInTheme()
  })

  // Switching density keeps the same commit at the top of the view.
  let lastRowH = 0
  $effect(() => {
    const h = rowH
    if (scroller && lastRowH && lastRowH !== h) setAnchor({ index: anchor.index, offset: (anchor.offset / lastRowH) * h })
    lastRowH = h
    schedule()
  })

  onMount(() => {
    const ro = new ResizeObserver(schedule)
    ro.observe(scroller)
    // The tokens hang off the page's root: its theme, and anything else set on it. Whatever
    // changes there, and however, the colours are read again.
    const themed = new MutationObserver(repaintInTheme)
    themed.observe(document.documentElement, { attributes: true })
    // Not passive: a scaled history handles the wheel itself.
    scroller.addEventListener('wheel', onWheel, { passive: false })
    // The canvas paints with the bundled fonts; repaint once they finish loading.
    void document.fonts.ready.then(schedule)
    document.fonts.addEventListener('loadingdone', schedule)
    void readTips().then((t) => (tips = t))
    void loadMarks()
    void loadFocus()
    void loadNoted()
    const off = onBackend('graph:progress', (p) => {
      if (p.path !== path) return
      if (p.late) {
        // News beside a load under a path focus: labels for the rows, the whole history's
        // count, a rename. Whether the load is going or done is as it was.
        cache.invalidate()
        void loadOutOf()
        void loadRenamed()
        schedule()
        return
      }
      if (p.done) void loadNoted()
      // The ruler's marks follow the history as it's read, a couple of seconds apart at most.
      if (p.done || performance.now() - marksAt > 2000) void loadMarks()
      cache.setTotal(p.rows, !p.done, p.paused, p.estimate)
      if (p.refsReady) cache.invalidate() // labels arrived after the first rows
      if (p.relaid) cache.invalidate() // lanes moved in rows already read (#1225)
      if (p.reset || p.done) {
        widest = 1
        railW = 0
      }
      if (p.reset && !p.done) {
        // A reload swapped in part way through its history: rows are stale.
        cache.invalidate()
        if (query) void runSearch()
        void followSelection()
        void followPicks()
      }
      if (p.done) {
        // A reload swaps in a new graph; anything cached may be stale.
        forgetDays()
        cache.invalidate()
        error = p.error
        void afterReload()
      }
      total = p.rows
      loading = !p.done
      paused = p.paused
      if (p.estimate) estimate = p.estimate
      schedule()
    })
    cache.ensure(0, 200)
    return () => {
      ro.disconnect()
      themed.disconnect()
      scroller.removeEventListener('wheel', onWheel)
      document.fonts.removeEventListener('loadingdone', schedule)
      off()
      clearTimeout(searchTimer)
      clearTimeout(sigTimer)
      clearTimeout(copiedTimer)
      clearTimeout(hoverTimer)
      clearTimeout(refitTimer)
      cancelAnimationFrame(frame)
    }
  })
</script>

<div class="graph" bind:clientWidth={ownWidth}>
  <div class="status" class:searching={searchIconOnly && (searchOpen || !!query.trim())} {@attach hosted(() => toolsHost)}>
    {#if mapView}
      {#if level < SQUEEZE.count}<span class="meta">{mapSummary}{historySince ? ` · since ${day(historySince)}` : ''}</span>{/if}
    {:else if error || rowError}
      <span class="error">Couldn't read history: {error || rowError}</span>
    {:else if level >= SQUEEZE.count}
      <!-- The count has left the bar: the search field's placeholder says it. -->
    {:else if loading && paused}
      <span class="meta" title="More history loads as you scroll, search or jump to a commit"
        >{total.toLocaleString()}{estimate > total ? ` of about ${estimate.toLocaleString()}` : ''} commits loaded</span
      >
    {:else if loading}
      <span class="meta">Loading history… {total.toLocaleString()} commits</span>
    {:else}
      <!-- A shallow clone's count is of what it has: since its edge, not since the start (#1006). -->
      <span class="meta" title={historySince ? 'A shallow clone: its older history is on the server only' : undefined}
        >{total.toLocaleString()}{focusPath && outOf ? ` of ${outOf.toLocaleString()}` : ''} commits{historySince ? ` since ${day(historySince)}` : ''}</span
      >
    {/if}
    {#if kindRows.length}<KindFilter rows={kindRows} onToggle={setKindView} iconOnly={level >= SQUEEZE.network} />{/if}
    {#if level < SQUEEZE.density}
    <ViewMenu views={menuViews(colorTheme.experimental)} current={colorTheme.view} iconOnly={level >= SQUEEZE.count} onPick={(v) => session.run(() => colorTheme.setView(v))} />
    {/if}
    {#if chipShown}
      <span class="focus" title={chipTitle}>
        <Icon name="focus" size={13} />{#if !searchIconOnly}<span class="focus-name"
            >Focused on {focus ? focusLabel : ''}{focus && focusPath ? ', in ' : ''}{#if focusPath}<code>{focusPath}</code>{/if}</span
          >{/if}
        <button class="btn sm quiet icon" onclick={stopFocusing} aria-label="Stop focusing" title={focusPath ? 'Stop focusing, and show the whole history again' : 'Stop focusing, and show every branch again'}><Icon name="close" size={13} /></button>
      </span>
      <!-- The name again, out of sight and with room, so the bar knows what the chip needs. Its
           words are drawn by CSS from data-t, so the page holds them once: a search of its text
           finds the chip alone. -->
      <span class="focus-measure" aria-hidden="true" bind:clientWidth={chipNameW}
        ><span data-t="Focused on {focus ? focusLabel : ''}{focus && focusPath ? ', in ' : ''}"></span>{#if focusPath}<code data-t={focusPath}></code>{/if}</span
      >
    {/if}
    {#if searchIconOnly && !searchOpen && !query.trim() && !mapView}
      <button class="btn sm quiet icon search-open" aria-label="Search commits" title="Search commits" aria-expanded="false" onclick={focusSearch}><Icon name="search" size={14} /></button>
    {/if}
    <!-- The map has no commits to search: the field keeps its place, out of sight and out of reach. -->
    <span class="search" class:closed={searchIconOnly && !searchOpen && !query.trim()} class:over={searchIconOnly} class:suggesting={suggestShown} class:away={mapView} inert={mapView}>
      <Icon name="search" size={14} />
      <input
        bind:this={searchInput}
        bind:value={query}
        oninput={() => {
          searchSoon()
          suggestSoon()
        }}
        onkeydown={onSearchKey}
        onfocus={suggestSoon}
        onblur={() => {
          if (!keepSuggestions) hideSuggestions()
          if (!query.trim()) searchOpen = false
        }}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={suggestShown}
        aria-controls={suggestShown ? suggestId : undefined}
        aria-activedescendant={suggestShown ? `${suggestId}-${suggestAt}` : undefined}
        type="search"
        placeholder={searchPlaceholder(level, total, loading, historySince ? day(historySince) : '')}
        title="Search subjects, authors and SHAs, or a trailer such as Co-authored-by: name or Closes: #12. has:reviewed-by finds any value of a trailer, a leading - finds the commits that don’t match, and has:note finds commits with a note."
        aria-label="Search commits"
      />
      {#if query.trim()}
        <span class="count">
          {#if matchTotal === 0}No matches{:else}{currentMatch >= 0 ? `${currentMatch + 1} of ` : ''}{matchTotal.toLocaleString()}{/if}
        </span>
        <button class="btn sm quiet icon step up" onclick={() => jump(-1)} disabled={!matchTotal} aria-label="Previous match" title="Previous match (Shift+Enter)"
          ><Icon name="chevron" size={13} /></button
        >
        <button class="btn sm quiet icon step" onclick={() => jump(1)} disabled={!matchTotal} aria-label="Next match" title="Next match (Enter)"><Icon name="chevron" size={13} /></button>
      {/if}
      {#if searchIconOnly}
        <button class="btn sm quiet icon" onclick={closeSearch} aria-label="Close search" title="Close search (Escape)"><Icon name="close" size={13} /></button>
      {/if}
      {#if suggestShown}
        <SearchSuggest
          id={suggestId}
          {query}
          items={suggested?.items ?? []}
          match={suggested?.match ?? ''}
          active={suggestAt}
          soFar={!!suggested && !suggested.status.done}
          find={onFindInFiles ? { count: findCount } : undefined}
          onFind={findInFiles}
          history={!!onHistorySearch}
          onHistory={historySearch}
          onPick={pickSuggestion}
          onSearch={() => jump(1)}
        />
      {/if}
    </span>
  </div>
  <!-- Focused on a file whose oldest commit here renamed it (#1062): the timeline follows no
       renames, as git log -- <path> doesn't, so its history under the old name isn't here. -->
  {#if focusPath && renamedFrom && rowsView}
    <p class="path-note" role="note">
      <Icon name="history" size={13} />
      <span>Before a rename it was <code>{renamedFrom}</code>, and its history from then isn’t here.</span>
      {#if onFileHistory}<button class="btn sm text" onclick={() => onFileHistory(focusPath)}>File history</button><span>follows renames.</span>{/if}
    </p>
  {/if}
  <!-- The first time a repository shows a help mark, what it means (#1370): a commit's own
       word, which a commit without it may simply not give. -->
  {#if helpNote && rowsView}
    <p class="path-note help-note" role="note" aria-label="What the help mark means">
      <Icon name="help" size={13} />
      <span>{HELP_NOTE}</span>
      <button class="btn sm text link" onclick={() => openInBrowser(HELP_DOCS)}>About the mark</button>
      <span class="note-actions">
        <button class="btn sm quiet" onclick={() => void hideHelpMarks()}>Hide these marks</button>
        <button class="btn sm" onclick={answerNote}>Got it</button>
      </span>
      {#if helpNoteError}<span class="note-error" role="alert">{helpNoteError}</span>{/if}
    </p>
  {/if}
  <!-- Compact is a table, so its columns are named. The timeline has one column of words. -->
  {#if columns?.refW && density === 'compact' && rowsView}
    <div class="columns" style:zoom={graphZoom} style:--ui-scale={graphZoom ? 1 : undefined}>
      <span style:left="12px">Branch / tag</span>
      {#if columns.graphW >= 56}<span style:left="{columns.refW + columns.m.pad}px">Graph</span>{/if}
      <span style:left="{columns.textX}px">Message</span>
      {#each columns.pinX as x, i (pins[i]?.key ?? i)}
        {#if pins[i]}
          {const chip = $derived(selectedChip(pins[i].key))}
          <span class="pin-head" style:left="{x}px" style:width="{columns.pinW - 8}px">
            <span class="pin-name" title="{pins[i].label}, pinned to rows">{pins[i].label}</span>
            {#if onFilterPick}
              <button
                class="btn sm quiet icon"
                onclick={() => chip && onFilterPick(chip.key, chip.value)}
                disabled={!chip}
                aria-label="Filter to the selected commit's {pins[i].label}"
                title={chip ? `Filter to ${pins[i].label}: ${chipValue(chip)}` : `The selected commit has no ${pins[i].label}`}><Icon name="filter" size={13} /></button
              >
            {/if}
          </span>
        {/if}
      {/each}
      {#if columns.authorW}
        <span style:left="{columns.authorX}px">
          Author
          <button class="btn sm quiet icon" onclick={searchAuthor} disabled={selected < 0} aria-label="Search for the selected commit's author" title="Search for the selected commit's author"><Icon name="filter" size={13} /></button>
        </span>
      {/if}
      {#if columns.dateW}<span style:left="{columns.dateX}px">When</span>{/if}
      <span style:left="{columns.shaX}px">SHA</span>
    </div>
  {/if}
  <div class="stage">
  <div class="viewport" inert={!rowsView} style:zoom={graphZoom} style:--ui-scale={graphZoom ? 1 : undefined}>
    <canvas bind:this={canvas}></canvas>
    <!-- The caller's row above the first commit. It's real DOM, so it keeps its own semantics and
         focus, placed where row zero is and scrolled with the history. It comes before the grid,
         so Tab reaches it first. It waits for the first layout, so it never sits somewhere else
         for a frame. -->
    {#if lead && columns && leadY !== null}
      <div class="lead" style:top="{leadY}px" style:height="{rowH}px" style:width="{leadWidth}px" onwheel={(e) => scrollBy(e.deltaY)}>
        {@render lead({ nodeX: laneAt(columns, 0), textX: columns.textX })}
      </div>
    {/if}
    <!-- The caller's row after the last commit, placed where it scrolls to. -->
    {#if tail && tailY !== null}
      <div class="tail" style:top="{tailY}px" style:height="{TAIL_H}px" style:width="{leadWidth}px" onwheel={(e) => scrollBy(e.deltaY)}>
        {@render tail()}
      </div>
    {/if}
    <!-- A path no commit here touched (#1062): said, with why it might be, rather than a blank
         timeline. Under Only these it's the filter that left nothing, which its strip says. -->
    {#if focusPath && !loading && !error && !rowError && total === 0 && !sparse}
      <div class="nothing" style:top="{(lead ? rowH : 0) + 8}px">
        <Empty note="nothing here"
          ><span>No commit {focus ? `on ${focusLabel}` : 'in this history'} touched <code>{focusPath}</code>. It may be spelled differently, or be on a branch {focus ? 'outside the focus' : 'that’s hidden'}.</span
          ><button class="btn sm text" onclick={stopFocusing}>Stop focusing</button></Empty
        >
      </div>
    {/if}
    <div
      class="scroller"
      bind:this={scroller}
      id={gridId}
      tabindex="0"
      role="grid"
      aria-multiselectable="true"
      aria-label="Commit history"
      aria-rowcount={span}
      title={hoveredSubject || undefined}
      onscroll={onScroll}
      onkeydown={onKey}
      onfocus={() => {
        gridFocused = true
        updateActions()
      }}
      onblur={(e) => {
        gridFocused = false
        // Tab from the graph lands on the row's actions: they have the focus from this moment,
        // or the card would go before the focus arrived.
        if (e.relatedTarget instanceof Node && (actionsEl?.contains(e.relatedTarget) || pinnedEl?.contains(e.relatedTarget))) actionsFocused = true
        updateActions()
      }}
      onclick={(e) => {
        const i = rowAt(e)
        if (i < 0) {
          // A fold's line opens and closes it.
          const fold = foldAtY(within(scroller, e).y)
          if (fold) toggleFold(fold)
          return
        }
        // A click on a pinned key's chip filters by its value, and selects nothing: the
        // commit may be about to leave the graph.
        const at = within(scroller, e)
        const chip = chipAt(i, at.x, at.y)
        if (chip) return onFilterPick?.(chip.key, chip.value)
        // Ctrl (⌘ on a Mac) and Shift select several (#1018).
        if (e.ctrlKey || e.metaKey || e.shiftKey) return pickWith(i, e.ctrlKey || e.metaKey, e.shiftKey)
        single(i)
        // A click on the note mark also asks for the note itself.
        const row = cache.get(i)
        if (row && onNoteMark(i, at.x)) onNote?.(row)
        // And one on the author, for the card about them.
        else if (row && onAuthorText(i, at.x, at.y)) askAuthor(i)
      }}
      onmousedown={(e) => {
        if (e.button !== 0 || !onDrop) return
        const i = rowAt(e)
        if (i >= 0) drag = { from: i, x: e.clientX, y: e.clientY, active: false }
      }}
      onmousemove={(e) => {
        if (drag && !drag.active && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) drag.active = true
        if (drag?.active) {
          const t = rowAt(e)
          if (t !== dropTarget) {
            dropTarget = t
            schedule()
          }
        }
        const i = rowAt(e)
        if (i !== hovered) {
          hovered = i
          schedule()
        }
        pointer = { x: e.clientX, y: e.clientY }
        const at = within(scroller, e)
        const over = foldAtY(at.y)?.key ?? ''
        const author = i >= 0 && !drag?.active && onAuthorText(i, at.x, at.y)
        const onChip = i >= 0 && !drag?.active ? chipAt(i, at.x, at.y) : undefined
        const chip = onChip ? chipId(onChip) : ''
        // A history search's mark names each file in full, in its tooltip.
        const change = i >= 0 && !drag?.active && !onChip ? (changeAt(i, at.x, at.y)?.says ?? '') : ''
        // The help mark says which tool, and that a row without one says nothing (#1366).
        const help = i >= 0 && !drag?.active && !onChip && !change ? helpAt(i, at.x) : ''
        if (over !== hoveredFold || author !== hoveredAuthor || chip !== hoveredChip || change !== hoveredChange || help !== hoveredHelp) {
          hoveredFold = over
          hoveredAuthor = author
          hoveredChip = chip
          hoveredChange = change
          hoveredHelp = help
          // A fold's line, an author and a chip all take a click.
          scroller.style.cursor = over || author || chip ? 'pointer' : ''
          scroller.title = onChip ? `Filter the graph to ${onChip.keyLabel}: ${chipValue(onChip)}` : change || help
          schedule()
        }
        updateExpanded()
        updateNoteCard()
      }}
      onmouseup={(e) => {
        const d = drag
        const target = dropTarget
        drag = null
        dropTarget = -1
        if (!d?.active) return
        schedule()
        const s = cache.get(d.from)
        const t = target >= 0 ? cache.get(target) : undefined
        if (s && t && t.id !== s.id) onDrop?.(s, cache.refsFor(s.id), t, cache.refsFor(t.id), e.clientX, e.clientY)
      }}
      oncontextmenu={(e) => {
        const i = rowAt(e)
        const row = i >= 0 ? cache.get(i) : undefined
        if (!row || !onContext) return
        e.preventDefault()
        // On a row of a selection of several, the menu is for all of them; on any other row,
        // that row is selected alone first.
        if (picks.length && has(picks, i) && onSelectionMenu) return onSelectionMenu(e.clientX, e.clientY)
        single(i)
        onContext(row, cache.refsFor(row.id), e.clientX, e.clientY)
      }}
      onmouseleave={(e) => {
        drag = null
        dropTarget = -1
        pointer = null
        // Moving onto the row's actions keeps the row hovered, so the card stays put.
        if (!(e.relatedTarget instanceof Node && actionsEl?.contains(e.relatedTarget))) hovered = -1
        updateExpanded()
        updateNoteCard()
        schedule()
      }}
    >
      <div class="spacer" style:height="{map.spacer}px"></div>
    </div>
    <!-- The ruler: the scrollbar, with the history marked on it. Its box can be dragged, and a
         press anywhere on it goes there. It isn't a Tab stop: the graph's own keys scroll, and
         everything a tick points at is reachable another way. -->
    <div
      class="ruler"
      bind:this={rulerEl}
      role="scrollbar"
      tabindex="-1"
      aria-controls={gridId}
      aria-label="Position in the history"
      aria-orientation="vertical"
      aria-valuemin="0"
      aria-valuemax="100"
      aria-valuenow={through}
      aria-valuetext={throughText}
      title={rulerTitle}
      onpointerdown={rulerDown}
      onpointermove={rulerMove}
      onpointerup={rulerUp}
      onpointercancel={rulerUp}
      onwheel={(e) => scrollBy(e.deltaY)}
    >
      <canvas bind:this={rulerCanvas}></canvas>
      <div class="ruler-box" class:dragging={!!dragMonth} style:top="{box.top}px" style:height="{box.height}px"></div>
      {#if dragMonth}<span class="ruler-when" style:top="{box.top + box.height / 2}px">{dragMonth}</span>{/if}
    </div>
    <!-- The hovered row's actions, or the selected row's while the graph has focus: copy the
         SHA, and the same menu right-click opens. Nothing here changes the repository on one
         click, since the card sits where a click can land. Tab reaches them after the grid. -->
    {#if actions}
      {const row = $derived(cache.get(actions.index))}
      {#if row}
        {const short = $derived(row.id.slice(0, 7))}
        {const i = $derived(actions.index)}
        {const labelCount = $derived(actions.labels)}
        <div
          class="row-actions"
          role="group"
          aria-label="Actions for {short}{prefs.helpMarks ? helpSpoken(row.help) : ''}"
          bind:this={actionsEl}
          style:top="{actions.top}px"
          in:fadeUp
          out:menuOut
          onfocusin={() => (actionsFocused = true)}
          onfocusout={(e) => {
            actionsFocused = !!(e.relatedTarget instanceof Node && (actionsEl?.contains(e.relatedTarget) || pinnedEl?.contains(e.relatedTarget)))
            updateActions()
          }}
          onmouseleave={(e) => {
            if (e.relatedTarget instanceof Node && scroller.contains(e.relatedTarget)) return
            hovered = -1
            schedule()
          }}
        >
          <!-- The row's chips are drawn on the canvas, where a pointer reaches them. These are
               the same chips for the keyboard and a screen reader: buttons, seen only while
               one has the focus. -->
          {#if onFilterPick}
            {#each cache.get(i)?.chips ?? [] as chip (chipId(chip))}
              <button class="chip-key" aria-pressed={chipPicked(chip)} aria-label={chipName(chip)} onclick={() => onFilterPick(chip.key, chip.value)}>
                <span class="key">{chip.keyLabel}</span>
                {chipValue(chip)}
              </button>
            {/each}
          {/if}
          {#if labelCount > 1}
            <button
              class="btn sm quiet icon"
              aria-label="All {labelCount} branches and tags on {short}"
              title="Every branch and tag on this commit"
              aria-expanded={pinned?.index === i}
              onclick={() => togglePinned(i)}
            >
              <Icon name="tag" size={14} />
            </button>
          {/if}
          <button class="btn sm quiet icon" aria-label={copied === i ? `Copied ${short}` : `Copy ${short}`} title={copied === i ? 'Copied' : 'Copy the full SHA'} onclick={() => copySha(i)}>
            <Icon name={copied === i ? 'check' : 'copy'} size={14} />
          </button>
          <button class="btn sm quiet icon" aria-label="Menu for {short}" title="Everything you can do here, as on right-click" aria-haspopup="menu" onclick={(e) => more(i, e.currentTarget)}>
            <Icon name="more" size={14} />
          </button>
        </div>
      {/if}
    {/if}
    <!-- Hover only, and it never takes the pointer: the commit panel has the same list for the
         keyboard and screen readers, and the row underneath keeps working. -->
    <!-- The way back to where you are: shown while the checked-out commit is out of view. It goes
         there without selecting anything. Tab reaches it after the row's actions. -->
    {#if goHead?.dir === 'out'}
      <p class="go-head out" in:fadeUp out:menuOut role="note" title="The checked-out commit doesn’t match the filter. Clear the filter, or switch it to Highlight, to see it.">
        <span class="name">{goHead.label}</span> isn’t in this filter
      </p>
    {:else if goHead}
      <button
        class="go-head"
        in:fadeUp
        out:menuOut
        aria-label="Go to the checked-out commit, {goHead.label}{goHead.count ? `, ${goHead.count.toLocaleString()} new` : ''}"
        title="Go to the checked-out commit ({formatShortcut('Alt+Home')})"
        onclick={goToHead}
      >
        <span class="arrow" class:down={goHead.dir === 'down'}><Icon name="chevron" size={14} /></span>
        <span class="name">{goHead.label}</span>
        {#if goHead.count}<span class="new">{goHead.count.toLocaleString()} new</span>{/if}
      </button>
    {/if}
    <div class="visually-hidden" role="status" aria-live="polite">{announce}</div>
    <!-- The notes of the commit whose mark the pointer is on. Hover only, and it never takes the
         pointer: the commit panel has the notes for the keyboard and screen readers, and a click on
         the mark goes there. -->
    {#if noteCard}
      <div class="note-card" aria-hidden="true" style:top="{Math.min(noteCard.top, Math.max(0, viewH - 120))}px" style:right="{noteCard.right}px" in:fadeUp>
        {#if noteCard.notes === null}
          <p class="quiet">Reading the note…</p>
        {:else if noteCard.notes.length === 0}
          <p class="quiet">The note is gone.</p>
        {:else}
          {#each noteCard.notes as n (n.ref)}
            <div class="one">
              {#if n.ref !== 'refs/notes/commits'}<span class="ref">{n.ref.replace(/^refs\/notes\//, '')}</span>{/if}
              <p>{n.text}</p>
            </div>
          {/each}
        {/if}
      </div>
    {/if}
    <!-- The same list, asked for from the row's label button: here each label is a button that
         opens its own menu, and Escape closes the list. Tab reaches it after the row's actions. -->
    {#if pinned}
      {const at = $derived(pinned.index)}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div
        class="ref-expand pinned"
        role="group"
        aria-label="Branches and tags on this commit"
        bind:this={pinnedEl}
        style:left="4px"
        style:top="{pinned.top}px"
        in:labelsUnfold
        out:labelsFold
        onfocusin={() => (actionsFocused = true)}
        onfocusout={(e) => {
          actionsFocused = !!(e.relatedTarget instanceof Node && (actionsEl?.contains(e.relatedTarget) || pinnedEl?.contains(e.relatedTarget)))
          updateActions()
        }}
        onkeydown={(e) => {
          if (e.key !== 'Escape') return
          e.stopPropagation()
          pinned = null
          scroller.focus()
        }}
      >
        {#each pinned.labels.slice(0, EXPANDED_REFS) as l (l.ref.name)}
          <button class="label-button" aria-haspopup="menu" aria-label="Menu for {l.text}" onclick={(e) => labelMenu(at, l, e.currentTarget)}><RefChip label={l} lane={pinned.lane} {focusPath} /></button>
        {/each}
        {#if pinned.labels.length > EXPANDED_REFS}
          <span class="more">and {pinned.labels.length - EXPANDED_REFS} more</span>
        {/if}
      </div>
    {/if}
    {#if columns?.refW}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <div
        class="label-edge"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the branch and tag column"
        aria-valuenow={columns.refW}
        aria-valuemin={LABEL_COLUMN.min}
        aria-valuemax={LABEL_COLUMN.max}
        tabindex="0"
        title="Drag to resize. Double-click to fit the labels again."
        style:left="{columns.refW - 3}px"
        onpointerdown={startLabelResize}
        onpointermove={labelResize}
        onpointerup={() => (labelDrag = null)}
        ondblclick={() => setLabelWidth(null)}
        onkeydown={labelResizeKey}
        onwheel={(e) => scrollBy(e.deltaY)}
      ></div>
    {/if}
    {#each expanded && expanded.index !== pinned?.index ? [expanded] : [] as open (open.index)}
      <div class="ref-expand" aria-hidden="true" style:left="{open.left}px" style:top="{open.top}px" in:labelsUnfold out:labelsFold>
        {#each open.labels.slice(0, EXPANDED_REFS) as l (l.ref.name)}
          <RefChip label={l} lane={open.lane} {focusPath} />
        {/each}
        {#if open.labels.length > EXPANDED_REFS}
          <span class="more">and {open.labels.length - EXPANDED_REFS} more</span>
        {/if}
      </div>
    {/each}
  </div>
  <!-- An experimental view loads its code the first time it shows: most people never open one. -->
  {#if colorTheme.view === 'horizontal'}
    <Lazy
      load={() => import('./HorizontalView.svelte')}
      {path}
      {cache}
      tick={rowsTick}
      count={span}
      {selected}
      {picks}
      headRow={() => headRow}
      remote={() => remote}
      dimmed={(i: number) => (!!matchSet && !matchSet.has(i)) || (!!highlight && !cache.get(i)?.match)}
      ruler={() => ({ ...marks, matches: rulerMatches })}
      {wip}
      folds={horizontalFolds}
      onSelect={(i: number, how?: { ctrl: boolean; shift: boolean; extend?: boolean }) => {
        if (how?.extend && selected >= 0) {
          // Shift with an arrow: grow or shrink from the last one clicked.
          const from = pivot >= 0 ? pivot : selected
          setPicks(shownBetween(from, i))
          pivot = from
          select(i)
        } else if (how && (how.ctrl || how.shift)) pickWith(i, how.ctrl, how.shift)
        else single(i)
      }}
      onEscape={() => clearSelection()}
      onSelectionMenu={onSelectionMenu}
      onContext={onContext}
      onDrop={onDrop}
    />
  {:else if mapView}
    <Lazy load={() => import('./MapView.svelte')} {path} tick={mapTick} onSummary={(text: string) => (mapSummary = text)} onShow={showFromMap} onAuthor={searchFromMap} onMenu={onContext ? mapMenu : undefined} {wip} />
  {/if}
  </div>
</div>

<style>
  .graph {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }

  .status {
    display: flex;
    align-items: center;
    /* One line at every width: the bar gives way in steps instead (see barSqueeze). */
    position: relative;
    gap: 6px 10px;
    min-height: 40px;
    box-sizing: border-box;
    padding: 6px 12px 6px 16px;
    border-bottom: 1px solid var(--paper-edge);
  }

  /* In the caller's bar: no rule or room of its own, since the bar has both. */
  .status:global(.hosted) {
    flex: 1;
    min-width: 0;
    min-height: 0;
    padding: 4px 4px 4px 12px;
    border-bottom: none;
    /* An open search covers the caller's whole bar, not only this share of it. */
    position: static;
  }

  /* A long count, such as a history still loading, is cut before it pushes anything out. */
  .status > :global(.meta) {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* The search box is what gives up width: the buttons keep theirs. */
  .status > :global(.btn) {
    flex: none;
    white-space: nowrap;
  }

  /* Only an icon's worth of room: the field waits behind its button, and opens over the bar. */
  .search.closed {
    display: none;
  }

  .search.away {
    visibility: hidden;
  }

  .search-open {
    margin-left: auto;
  }

  .status.searching > :global(*:not(.search)) {
    visibility: hidden;
  }

  .search.over {
    position: absolute;
    inset: 0;
    z-index: 2;
    padding: 0 8px 0 12px;
    background: var(--paper);
  }

  .search.over input {
    max-width: none;
  }

  /* Over the bar the search is a layer of its own, under the graph's ruler: its list of
     suggestions lifts it above, where a menu in the bar would be. */
  .search.over.suggesting {
    z-index: 20;
  }

  .search {
    position: relative;
    flex: 1 1 150px;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
    color: var(--ink-mute);
  }

  .search :global(svg),
  .search .count,
  .search .step {
    flex: none;
  }

  .search input {
    flex: 1 1 260px;
    width: 0;
    min-width: 90px;
    max-width: 260px;
    height: 28px;
    padding: 0 10px;
    font-size: calc(13px * var(--ui-scale));
    border-radius: var(--r-sm);
  }

  .search input:focus {
    border-color: var(--link);
    outline: none;
    box-shadow: 0 0 0 3px var(--selection);
  }

  .focus {
    flex: 0 1 auto;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    padding-left: 8px;
    border-radius: var(--r-sm);
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink-soft);
    background: color-mix(in srgb, var(--accent-a) 14%, transparent);
  }

  .focus-name code {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
  }

  .focus-name {
    overflow: hidden;
    max-width: 260px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* The chip's name with room, measured and never seen: as the chip sets it, but uncut. */
  .focus-measure {
    position: absolute;
    top: 0;
    left: 0;
    display: inline-block;
    visibility: hidden;
    pointer-events: none;
    font-size: calc(13px * var(--ui-scale));
    white-space: nowrap;
  }

  .focus-measure code {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
  }

  .focus-measure [data-t]::before {
    content: attr(data-t);
    white-space: pre;
  }

  /* Under the bar, as the smart filter's strip is: the whole width, wrapping on a narrow one. */
  .path-note {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
    margin: 0;
    padding: 5px 12px;
    border-bottom: 1px dashed var(--paper-edge);
    background: var(--paper);
    font-size: calc(13px * var(--ui-scale));
    line-height: 1.4;
    color: var(--ink-soft);
  }

  .help-note .note-actions {
    display: inline-flex;
    gap: 6px;
    margin-left: auto;
  }

  .help-note .note-error {
    flex-basis: 100%;
    color: var(--danger);
  }

  .path-note :global(svg) {
    flex: none;
    color: var(--accent);
  }

  .path-note code,
  .nothing code {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    overflow-wrap: anywhere;
  }

  /* Where the first commit would be, under the working tree's row. */
  .nothing {
    position: absolute;
    z-index: 1;
    left: 0;
    right: 0;
    padding: 0 16px;
  }

  .step.up {
    transform: rotate(180deg);
  }

  .step.up:hover:not(:disabled) {
    transform: rotate(180deg) translateY(1px);
  }

  .count {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-mute);
    white-space: nowrap;
  }

  .error {
    color: var(--danger);
  }

  .columns {
    position: relative;
    flex: none;
    height: 28px;
    overflow: hidden;
    border-bottom: 1px solid var(--paper-edge);
    background: var(--paper-warm);
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ink-mute);
  }

  /* A pinned key's heading keeps to its column: a long name is cut, not run into the next. */
  .columns .pin-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .columns > span {
    position: absolute;
    top: 0;
    height: 100%;
    display: flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
  }

  /* The canvas paints the visible rows; the transparent scroller above it provides the
     native scrollbar and input, with a spacer as tall as all rows. */
  /* The rows, and whichever experimental view covers them. */
  .stage {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }

  .viewport {
    position: relative;
    flex: 1;
    min-height: 0;
    /* The canvas keeps its size until the next frame. If it overflowed when the column header
       arrived, an outer scrollbar would narrow the graph enough to send the header away again. */
    overflow: hidden;
  }

  canvas {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .lead,
  .tail {
    position: absolute;
    z-index: 1;
    left: 0;
    display: flex;
  }

  .scroller {
    position: absolute;
    inset: 0;
    overflow-y: auto;
    overflow-x: hidden;
    outline: none;
    /* The ruler is the scrollbar. The scroll area stays for the wheel and the keyboard. */
    scrollbar-width: none;
  }

  .scroller::-webkit-scrollbar {
    display: none;
  }

  .ruler {
    position: absolute;
    z-index: 3;
    top: 0;
    right: 0;
    bottom: 0;
    width: 14px;
    box-sizing: border-box;
    border-left: 1px solid var(--hairline);
    background: var(--paper-warm);
    touch-action: none;
    cursor: default;
  }

  .ruler canvas {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .ruler-box {
    position: absolute;
    left: 1px;
    right: 0;
    box-sizing: border-box;
    border: 1px solid var(--ink-mute);
    border-radius: var(--r-xs, 3px);
    background: var(--wash-hover);
    pointer-events: none;
  }

  .ruler:hover .ruler-box,
  .ruler-box.dragging {
    border-color: var(--ink);
  }

  /* The month under the box, beside it while it's dragged. */
  .ruler-when {
    position: absolute;
    right: 20px;
    transform: translateY(-50%);
    padding: 2px 8px;
    border-radius: var(--r-sm);
    background: var(--ink);
    color: var(--paper);
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    white-space: nowrap;
    pointer-events: none;
  }

  .spacer {
    width: 1px;
  }

  .ref-expand {
    position: absolute;
    z-index: 2;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    box-sizing: border-box;
    max-width: min(420px, calc(100% - 16px));
    padding: 4px;
    border: 1px solid var(--paper-edge);
    border-radius: var(--r-md);
    background: var(--paper);
    box-shadow: var(--shadow);
    pointer-events: none;
  }

  .ref-expand.pinned {
    pointer-events: auto;
  }

  /* Over the subject column, clear of the SHAs, the marks and a row's actions on the right. */
  .go-head {
    position: absolute;
    z-index: 2;
    right: 140px;
    bottom: 14px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: calc(100% - 156px);
    height: 32px;
    padding: 0 12px 0 8px;
    border: 0;
    border-radius: 16px;
    background: var(--paper);
    box-shadow:
      0 0 0 1px var(--paper-edge),
      var(--shadow);
    font-family: var(--font-ui);
    font-size: calc(13px * var(--ui-scale));
    font-weight: 500;
    color: var(--ink);
    cursor: pointer;
    white-space: nowrap;
  }

  .go-head:hover {
    background: var(--paper-warm);
  }

  /* A row's chip as a button, for the keyboard: out of sight until it has the focus, then an
     outline on paper in mono, as the canvas draws it, with the usual rose ring. */
  .chip-key {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 22px;
    padding: 0 7px;
    border: 1px solid var(--paper-edge);
    border-radius: 5px;
    background: var(--paper);
    color: var(--ink);
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    white-space: nowrap;
    cursor: pointer;
  }

  .chip-key .key {
    color: var(--ink-mute);
  }

  .chip-key:not(:focus-visible) {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    border: 0;
    overflow: hidden;
    clip-path: inset(50%);
  }

  .chip-key:focus-visible {
    outline: 2px solid var(--link);
    outline-offset: 2px;
  }

  .chip-key[aria-pressed='true'] {
    background: var(--selected);
  }

  /* The checked-out commit isn't in the graph: it says so where the way back would be, and
     goes nowhere. */
  .go-head.out {
    margin: 0;
    padding: 0 12px;
    font-weight: 400;
    color: var(--ink-soft);
    cursor: default;
  }

  .go-head.out:hover {
    background: var(--paper);
  }

  .go-head.out .name {
    font-weight: 600;
    color: var(--ink);
  }

  .go-head:focus-visible {
    outline: 2px solid var(--link);
    outline-offset: 2px;
  }

  .go-head .arrow {
    display: inline-flex;
    transform: rotate(180deg);
  }

  .go-head .arrow.down {
    transform: none;
  }

  .go-head .name {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .go-head .new {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--link-hover);
  }

  .note-card {
    position: absolute;
    z-index: 2;
    display: flex;
    flex-direction: column;
    gap: 8px;
    box-sizing: border-box;
    width: max-content;
    max-width: min(360px, calc(100% - 16px));
    padding: 8px 10px;
    border: 1px solid var(--paper-edge);
    border-radius: var(--r-md);
    background: var(--paper);
    box-shadow: var(--shadow);
    pointer-events: none;
    font-size: calc(13px * var(--ui-scale));
    line-height: 1.45;
  }

  .note-card p {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    /* The first lines say what the note is; the commit panel has all of it. */
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 5;
    line-clamp: 5;
    overflow: hidden;
  }

  .note-card .quiet {
    color: var(--ink-mute);
    font-style: italic;
  }

  .note-card .ref {
    display: block;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ink-mute);
  }

  .label-button {
    display: flex;
    max-width: 100%;
    padding: 0;
    border: 0;
    border-radius: var(--r-sm);
    background: none;
    cursor: pointer;
  }

  /* The edge between the labels and the graph: drag it to resize the label column. */
  .label-edge {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 6px;
    z-index: 1;
    cursor: col-resize;
    touch-action: none;
    transition: background-color var(--dur-quick);
  }

  .label-edge:hover,
  .label-edge:focus-visible {
    background: var(--link);
    outline: none;
  }

  /* Less motion: the system asks for it, or the theme is High Contrast (data-less-motion, #1163). */
  :global(:root[data-less-motion]) .label-edge {
    transition: none;
  }

  .more {
    padding: 2px 7px;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-mute);
  }

  /* On paper over the SHA column, with a hairline, so it reads as a thing on the row rather than
     part of it. Short enough for a compact row. */
  .row-actions {
    position: absolute;
    z-index: 2;
    /* Clear of the ruler. */
    right: 22px;
    display: flex;
    gap: 2px;
    padding: 2px;
    border-radius: var(--r-md);
    background: var(--paper);
    box-shadow: 0 0 0 1px var(--paper-edge);
  }

  .row-actions .btn {
    width: 24px;
    height: 24px;
  }
</style>
