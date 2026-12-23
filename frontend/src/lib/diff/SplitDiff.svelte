<script lang="ts">
  // The split view: old and new side by side, drawn from the Go diff. With the ribbon, the
  // sides aren't padded to line up: each scrolls as a plain file, the two move together, and
  // curved bands in the gap join each change's old lines to its new ones (after RibbonDiff).
  // Without it, MergeView pads them so changed lines sit level.
  import { Change, MergeView } from '@codemirror/merge'
  import { EditorState, type Extension } from '@codemirror/state'
  import { Decoration, EditorView, lineNumbers, MatchDecorator, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view'
  import { followCodeSize } from '../codeSize'
  import { followCodeGround } from '../codeTheme'
  import { findPattern, type FindOptions } from '../find/find'
  import { syntaxHighlighting } from '@codemirror/language'
  import { codeHighlighter } from '../codeHighlight'
  import { bandPath, edgePath, inStop, mapLine, movesByLine, moveTone, viewOps, type Result, type Stop } from './blocks'
  import { languageFor } from './highlight'
  import { setCurrent, setHot, sideMarks, sideModel, type Side, type SideActions } from './sideMarks'
  import { splitLines, written } from './lineDiff'
  import type { Actions } from './UnifiedDiff.svelte'
  import { wrap } from './wrap.svelte'
  import Icon from '../ui/Icon.svelte'

  let {
    path,
    oldText,
    newText,
    diff,
    actions = {},
    ribbon = true,
    hideFormatting = false,
    stops = [],
    current = -1,
    jump = 0,
    labels,
    onStep,
    onCompare,
    onPick,
    find,
  }: {
    path: string
    oldText: string
    newText: string
    diff: Result
    /** Staging, unstaging and discarding, for the change being read or the lines selected,
     * as the unified view's hunk and line buttons do (#1233). */
    actions?: Actions
    /** A search whose text is marked on both sides: a history search's, in a commit's diff
     * (#982). */
    find?: FindOptions
    ribbon?: boolean
    /** Draws formatting-only blocks as unchanged. */
    hideFormatting?: boolean
    stops?: Stop[]
    /** The stop being read, or -1. */
    current?: number
    /** Counts the requests to scroll to the current stop. */
    jump?: number
    labels: { before: string; after: string }
    onStep: (by: 1 | -1) => void
    /** Opens a move that changed against where it came from, by its index. */
    onCompare?: (move: number) => void
    /** Makes a stop the one being read: scrolling to it, as a click on a move's note does, or
     * where it is, as a click in the change does. */
    onPick?: (stop: number, scroll?: boolean) => void
  } = $props()

  // --- Staging (#1233) ------------------------------------------------------------------

  let staging = $derived(!!(actions.apply || actions.revert))
  let oldLines = $derived(splitLines(oldText))
  let newLines = $derived(splitLines(newText))
  /** The changes as staging rebuilds the file from them. Only views that stage need them. */
  let ops = $derived(staging ? viewOps(diff.blocks ?? [], oldLines.length, newLines.length, hideFormatting) : [])
  let moved = $derived(movesByLine(diff.moves ?? []))
  /** Each changed line's op, by side. */
  let opAt = $derived.by(() => {
    const at = { old: new Map<number, number>(), new: new Map<number, number>() }
    ops.forEach((op, i) => {
      if (op.kind === 'del') at.old.set(op.oldIndex, i)
      else if (op.kind === 'add') at.new.set(op.newIndex, i)
    })
    return at
  })
  /** The lines selected on each side, counting from 0. */
  let picked = $state<Record<Side, number[]>>({ old: [], new: [] })
  /** The changes those lines are, by op. */
  let chosen = $derived(new Set((['old', 'new'] as const).flatMap((s) => picked[s].flatMap((l) => opAt[s].get(l) ?? []))))
  let stop = $derived(staging ? stops[current] : undefined)
  /** Whether the change being read is on screen. Its buttons are offered only while it is, so
   * nothing is staged or discarded out of sight. */
  let inView = $state(true)
  let busy = $state(false)
  /** The action asking "Really discard?", until it's pressed again or anything else changes. */
  let confirming = $state<string | null>(null)
  $effect(() => {
    void stop
    void chosen
    void inView
    confirming = null
  })
  /** A write is under way: the views it builds again go to the change then being read, if
   * that's out of view, as the next hunk comes up in its place in the unified view. */
  let wrote = false

  /** "Apply" puts the chosen changes in; "revert" takes them out and keeps the rest. */
  async function run(which: 'apply' | 'revert', pick: (i: number) => boolean, key: string) {
    const action = actions[which]
    if (!action) return
    if (which === 'revert' && actions.revert?.danger && confirming !== key) {
      confirming = key
      return
    }
    confirming = null
    const content = written(which, ops, oldLines, newLines, pick)
    busy = true
    wrote = true
    try {
      await action.run(content)
    } finally {
      busy = false
    }
  }

  /** The lines a side's selection covers. One that ends at a line's start leaves that line out. */
  function selectedLines(view: EditorView): number[] {
    const doc = view.state.doc
    const out: number[] = []
    for (const r of view.state.selection.ranges) {
      if (r.empty) continue
      const first = doc.lineAt(r.from).number
      let last = doc.lineAt(r.to).number
      if (last > first && doc.line(last).from === r.to) last--
      for (let n = first; n <= last; n++) out.push(n - 1)
    }
    return [...new Set(out)]
  }

  /** Follows a side's selection: lines selected for staging them, and a click in a change
   * makes that change the one being read, where it is. */
  function selecting(side: Side): Extension {
    return EditorView.updateListener.of((u) => {
      if (!u.selectionSet) return
      picked = { ...picked, [side]: selectedLines(u.view) }
      const sel = u.state.selection.main
      if (!sel.empty || !u.transactions.some((tr) => tr.isUserEvent('select.pointer'))) return
      const i = opAt[side].get(u.state.doc.lineAt(sel.head).number - 1)
      if (i === undefined) return
      const s = stops.findIndex((st) => inStop(ops[i], st, moved))
      if (s >= 0 && s !== current) onPick?.(s, false)
    })
  }

  function clearSelection() {
    for (const v of [left, right, merge?.a, merge?.b]) v?.dispatch({ selection: { anchor: v.state.selection.main.head } })
    picked = { old: [], new: [] }
  }

  /** Where the new side was scrolled to when its views were last torn down, to come back to. */
  let kept: { path: string; line: number; top: number } | null = null

  /** The rename whose places are lit up on both sides, from 1, or 0. */
  let hot = 0
  function toggleHot(r: number) {
    hot = hot === r ? 0 : r
    for (const v of [left, right, merge?.a, merge?.b]) v?.dispatch({ effects: setHot.of(hot) })
  }

  /** Goes to a move: its stop becomes the one being read, which brings both ends into view. */
  function goToMove(k: number) {
    const s = stops.findIndex((st) => st.kind === 'move' && st.move === k)
    if (s >= 0) onPick?.(s)
  }

  /** The ribbon's width; the canvas draws the bands across 74 of its 76 pixels. */
  const W = 74

  let host = $state<HTMLDivElement>()
  let leftHost = $state<HTMLDivElement>()
  let rightHost = $state<HTMLDivElement>()
  let svg = $state<SVGSVGElement>()
  let left: EditorView | undefined
  let right: EditorView | undefined
  let merge: MergeView | undefined

  interface Band {
    key: string
    kind: Stop['kind']
    /** A move's colour, cycling. */
    tone: string
    d: string
    top: string
    bottom: string
    current: boolean
  }
  let bands = $state<Band[]>([])
  let height = $state(0)
  const gradient = `ribbon-change-${Math.random().toString(36).slice(2, 8)}`

  /** Where each line starts in a text, as CodeMirror counts: line i at starts[i], the end at starts[n]. */
  function starts(text: string): number[] {
    const out = [0]
    for (const l of splitLines(text)) out.push(out[out.length - 1] + l.length)
    return out
  }

  function base(lang: Extension | null, wrapped: boolean, search: FindOptions | undefined): Extension[] {
    return [
      EditorView.editable.of(false),
      EditorState.readOnly.of(true),
      lineNumbers(),
      followCodeSize,
      syntaxHighlighting(codeHighlighter),
      followCodeGround(),
      ...(wrapped ? [EditorView.lineWrapping] : []),
      ...(lang ? [lang] : []),
      ...(search ? [foundMarks(search)] : []),
    ]
  }

  /** Marks what a search finds wherever it's drawn, as Find marks it in a file. */
  function foundMarks(search: FindOptions): Extension {
    const re = findPattern(search)
    if (!re || !search.text) return []
    const decorator = new MatchDecorator({ regexp: re, decoration: Decoration.mark({ class: 'found' }), maxLength: 2000 })
    return ViewPlugin.fromClass(
      class {
        marks: DecorationSet
        constructor(view: EditorView) {
          this.marks = decorator.createDeco(view)
        }
        update(u: ViewUpdate) {
          this.marks = decorator.updateDeco(u, this.marks)
        }
      },
      { decorations: (v) => v.marks },
    )
  }

  // Build the views whenever the inputs, the layout or word wrap change.
  $effect(() => {
    const [p, a, b, d, wrapped, withRibbon, hide, search] = [path, oldText, newText, diff, wrap.on, ribbon, hideFormatting, find]
    let cancelled = false
    const cleanups: (() => void)[] = []
    hot = 0
    const act: SideActions = { rename: toggleHot, pick: goToMove, compare: onCompare }
    picked = { old: [], new: [] }
    void languageFor(p).then((lang) => {
      if (cancelled) return
      const ext = base(lang, wrapped, search)
      settling = true
      chase = wrote
      wrote = false
      if (withRibbon && leftHost && rightHost) {
        const redraw = EditorView.updateListener.of((u) => {
          if (u.geometryChanged || u.viewportChanged || u.heightChanged) schedule()
        })
        left = new EditorView({ doc: a, extensions: [...ext, sideMarks(sideModel(d, 'old', hide), act), redraw, selecting('old')], parent: leftHost })
        right = new EditorView({ doc: b, extensions: [...ext, sideMarks(sideModel(d, 'new', hide), act), redraw, selecting('new')], parent: rightHost })
        cleanups.push(linkScrolling(left, right))
        const resize = new ResizeObserver(() => schedule())
        if (svg) resize.observe(svg)
        cleanups.push(() => resize.disconnect())
        // Back where the same file was, unless a change is waiting to be scrolled to, as one
        // is for a file just opened. stayPut tells by the jump showCurrent hasn't taken yet,
        // so it goes first. The other way round, it put a diff back at the top: the path
        // changes before the new file's text arrives, so the views are built at the top for it
        // once already.
        stayPut(p)
        showCurrent()
        schedule()
      } else if (!withRibbon && host) {
        const sa = starts(a)
        const sb = starts(b)
        // Hidden formatting still lines the sides up; it just isn't marked.
        const changes = (d.blocks ?? []).map((blk) => new Change(sa[blk.oldStart], sa[blk.oldEnd], sb[blk.newStart], sb[blk.newEnd]))
        merge = new MergeView({
          a: { doc: a, extensions: [...ext, sideMarks(sideModel(d, 'old', hide), act), selecting('old')] },
          b: { doc: b, extensions: [...ext, sideMarks(sideModel(d, 'new', hide), act), selecting('new')] },
          parent: host,
          collapseUnchanged: { margin: 3, minSize: 6 },
          gutter: true,
          highlightChanges: false,
          diffConfig: { override: () => changes },
        })
        // The ribbon's redraw keeps up with scrolling there; here, only whether the change
        // being read is on screen needs to.
        const m = merge
        m.dom.addEventListener('scroll', schedule, { passive: true })
        cleanups.push(() => m.dom.removeEventListener('scroll', schedule))
        stayPut(p)
        showCurrent()
      }
    })
    return () => {
      cancelled = true
      for (const c of cleanups) c()
      // The same file built again, as after staging part of it, comes back to the same place.
      if (right) kept = { path: p, line: lineAtY(right, right.scrollDOM.scrollTop - pad(right)), top: 0 }
      else if (merge) kept = { path: p, line: 0, top: merge.dom.scrollTop }
      left?.destroy()
      right?.destroy()
      merge?.destroy()
      left = right = merge = undefined
      bands = []
    }
  })

  /** Back to where the same file was before its views were built again, unless a change is
   * being scrolled to. */
  function stayPut(p: string) {
    const was = kept
    kept = null
    if (!was || was.path !== p || jump !== scrolledFor) return settled()
    if (merge) {
      merge.dom.scrollTop = was.top
      for (const v of [merge.a, merge.b]) v.requestMeasure(lookAgain)
      return settled()
    }
    const view = right
    if (!view) return settled()
    view.requestMeasure({
      read: () => docY(view, was.line) + pad(view),
      write: (top) => {
        driver = view
        scrollTo(view, top)
        settled()
      },
    })
  }

  /** Views just built, and not yet back where they were. Until they are, whether the change
   * being read is on screen can't be told. */
  let settling = false
  /** The views were built again by a write: once they're back in place, go to the change being
   * read if it's out of view. */
  let chase = false
  function settled() {
    settling = false
    schedule()
  }

  /** Keeps up with whether the change being read is on screen. */
  function look() {
    if (settling || !(right ?? merge?.b)) return
    const s = stops[current]
    inView = !s || shows(s)
    if (chase) {
      chase = false
      if (!inView) onPick?.(current)
    }
  }

  /** Whether some of a change is on screen, on either side: half a line of it at least. */
  function shows(s: Stop): boolean {
    const sides = [
      [left ?? merge?.a, s.oldStart, s.oldEnd],
      [right ?? merge?.b, s.newStart, s.newEnd],
    ] as const
    for (const [view, from, to] of sides) {
      if (!view) continue
      const box = (merge?.dom ?? view.scrollDOM).getBoundingClientRect()
      const top = view.documentTop + docY(view, from)
      const bottom = to > from ? view.documentTop + docY(view, to) : top
      const m = view.defaultLineHeight / 2
      if (bottom - m >= box.top && top + m <= box.bottom) return true
    }
    return false
  }

  // Outline the change being read, and scroll to it when asked. A request can come before the
  // views are built, as opening at the first change makes it (#1172). It waits for them.
  let scrolledFor = 0
  $effect(() => {
    void current
    void stops
    void jump
    showCurrent()
  })

  function showCurrent() {
    const stop = stops[current]
    const l = left ?? merge?.a
    const r = right ?? merge?.b
    if (!l || !r) return
    const moved = stop?.kind === 'move'
    l.dispatch({ effects: setCurrent.of(stop ? { from: stop.oldStart, to: stop.oldEnd, moved } : null) })
    r.dispatch({ effects: setCurrent.of(stop ? { from: stop.newStart, to: stop.newEnd, moved } : null) })
    if (stop && jump !== scrolledFor) {
      scrolledFor = jump
      if (left && right) {
        // The new side leads, and the old one follows it as it scrolls (linkScrolling). This
        // waits for the new side to measure itself: until then, a view just built guesses
        // its line heights.
        const view = right
        view.requestMeasure({
          read: () => docY(view, stop.newStart) + pad(view) - view.scrollDOM.clientHeight / 3,
          write: (top) => {
            driver = view
            scrollTo(view, top)
          },
        })
      } else {
        const line = r.state.doc.line(Math.min(stop.newStart + 1, r.state.doc.lines))
        r.dispatch({ effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 80 }) })
      }
    }
    schedule()
  }

  // --- Scrolling together ---------------------------------------------------------------

  /** The side the reader is moving. Scrolls of the other side are ours, following it. */
  let driver: EditorView | undefined

  function linkScrolling(a: EditorView, b: EditorView): () => void {
    const offs: (() => void)[] = []
    for (const [view, other] of [
      [a, b],
      [b, a],
    ] as const) {
      const take = () => (driver = view)
      for (const ev of ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const) {
        view.dom.addEventListener(ev, take, { passive: true })
        offs.push(() => view.dom.removeEventListener(ev, take))
      }
      const onScroll = () => {
        if (driver === view) follow(view, other)
        schedule()
      }
      view.scrollDOM.addEventListener('scroll', onScroll, { passive: true })
      offs.push(() => view.scrollDOM.removeEventListener('scroll', onScroll))
    }
    return () => offs.forEach((f) => f())
  }

  /** The gap between the scroller's top and the document's, at scrollTop 0. */
  function pad(view: EditorView): number {
    return view.documentTop - view.scrollDOM.getBoundingClientRect().top + view.scrollDOM.scrollTop
  }

  /** The document height of the top of a line (counting from 0, fractions allowed). */
  function docY(view: EditorView, line: number): number {
    const doc = view.state.doc
    const i = Math.floor(line)
    if (i + 1 > doc.lines) return view.lineBlockAt(doc.line(doc.lines).from).bottom
    const blk = view.lineBlockAt(doc.line(i + 1).from)
    return blk.top + (line - i) * blk.height
  }

  /** The line (with a fraction) at a document height. */
  function lineAtY(view: EditorView, y: number): number {
    const blk = view.lineBlockAtHeight(Math.max(0, y))
    const n = view.state.doc.lineAt(blk.from).number - 1
    return n + (blk.height > 0 ? Math.min(1, Math.max(0, (y - blk.top) / blk.height)) : 0)
  }

  /** Scrolls `to` so the line across from `from`'s middle sits at its middle. */
  function follow(from: EditorView, to: EditorView) {
    const anchor = from.scrollDOM.clientHeight / 2
    const line = lineAtY(from, from.scrollDOM.scrollTop + anchor - pad(from))
    const there = mapLine(diff.blocks ?? [], line, from === left ? 'old' : 'new')
    scrollTo(to, docY(to, there) + pad(to) - anchor)
  }

  /** Asks a side only to measure again, after we've scrolled it. CodeMirror draws the lines in
   * view when it hears of a scroll, but a side just built ignores scroll events until it learns
   * it's on screen, and a scroll made in its own measure isn't looked at again. Either way the
   * side stayed scrolled past the lines it had drawn: blank, until something else moved it. */
  const lookAgain = { key: 'split-scrolled', read: () => null }
  function scrollTo(view: EditorView, top: number) {
    view.scrollDOM.scrollTop = top
    view.requestMeasure(lookAgain)
  }

  // --- The ribbon -----------------------------------------------------------------------

  let frame = 0
  function schedule() {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      draw()
      look()
    })
  }

  function draw() {
    if (!left || !right || !svg) return
    const box = svg.getBoundingClientRect()
    height = box.height
    const lt = left.documentTop - box.top
    const rt = right.documentTop - box.top
    const stop = stops[current]
    const out: Band[] = []
    const add = (key: string, kind: Stop['kind'], o0: number, o1: number, n0: number, n1: number, isCurrent: boolean, tone = '') => {
      const ot = lt + docY(left!, o0)
      const ob = o1 > o0 ? lt + docY(left!, o1) : ot
      const nt = rt + docY(right!, n0)
      const nb = n1 > n0 ? rt + docY(right!, n1) : nt
      if (Math.max(ob, nb) < 0 || Math.min(ot, nt) > box.height) return
      out.push({ key, kind, tone, d: bandPath(ot, ob, nt, nb, W), top: edgePath(ot, nt, W), bottom: edgePath(ob, nb, W), current: isCurrent })
    }
    for (const s of stops) {
      add(`${s.kind}${s.block ?? s.move}`, s.kind, s.oldStart, s.oldEnd, s.newStart, s.newEnd, s === stop, s.kind === 'move' ? `t${moveTone(s.move ?? 0)}` : '')
    }
    // Moves cross the others, so they're drawn last; the band being read goes on top.
    out.sort((x, y) => Number(x.kind === 'move') - Number(y.kind === 'move') || Number(x.current) - Number(y.current))
    bands = out
  }
</script>

<div class={['split', ribbon && 'ribbon']}>
  {#if ribbon}
    <div class="heads">
      <span class="head" title={labels.before}>{labels.before}</span>
      <span class="rnav">
        <button class="nav-btn" aria-label="Previous change" title="Previous change (Shift+F7)" onclick={() => onStep(-1)} disabled={!stops.length}
          ><span class="up"><Icon name="chevron" size={12} /></span></button
        >
        <button class="nav-btn" aria-label="Next change" title="Next change (F7)" onclick={() => onStep(1)} disabled={!stops.length}
          ><span class="down"><Icon name="chevron" size={12} /></span></button
        >
      </span>
      <span class="head" title={labels.after}>{labels.after}</span>
    </div>
    <div class="panes">
      <div class="pane" bind:this={leftHost} data-side="old"></div>
      <svg class="gap" bind:this={svg} aria-hidden="true" width={W} {height} viewBox="0 0 {W} {height}">
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2={W} y2="0" gradientUnits="userSpaceOnUse">
            <stop class="from" offset="0"></stop>
            <stop class="to" offset="1"></stop>
          </linearGradient>
        </defs>
        {#each bands as b (b.key)}
          <g class={[`band ${b.kind} ${b.tone}`, b.current && 'current']} data-band={b.key}>
            <path class="fill" d={b.d} style:fill={b.kind === 'change' ? `url(#${gradient})` : undefined}></path>
            <path class="edge" d={b.top}></path>
            <path class="edge" d={b.bottom}></path>
          </g>
        {/each}
      </svg>
      <div class="pane" bind:this={rightHost} data-side="new"></div>
    </div>
  {:else}
    <div class="merge" bind:this={host}></div>
  {/if}
  {#if chosen.size || stop}
    <!-- What the unified view's hunk and line buttons do, for the lines selected or else the
         change being read (#1233). -->
    <footer class="stagebar" aria-label={chosen.size ? 'Selected lines' : 'This change'}>
      {#if chosen.size}
        <span class="what">{chosen.size} {chosen.size === 1 ? 'line' : 'lines'} selected</span>
        {@render buttons('lines', (i) => chosen.has(i), 'lines')}
        <button class="btn sm text" onclick={clearSelection}>Clear</button>
      {:else if stop && inView}
        {const s = $derived(stop)}
        <span class="what">Change {current + 1} of {stops.length}</span>
        {@render buttons('change', (i) => inStop(ops[i], s, moved), `stop${current}`)}
      {:else}
        <!-- Scrolled away from it: nothing is staged or discarded out of sight. -->
        <span class="what">Change {current + 1} of {stops.length} is out of view</span>
        <button class="btn sm text" onclick={() => onPick?.(current)}>Show it</button>
      {/if}
    </footer>
  {/if}
</div>

{#snippet buttons(noun: string, pick: (i: number) => boolean, key: string)}
  {#if actions.apply}
    <button class="btn sm secondary" disabled={busy} onclick={() => run('apply', pick, key)}>{actions.apply.label} {noun}</button>
  {/if}
  {#if actions.revert}
    <button class={['btn sm', actions.revert.danger && confirming === key ? 'danger' : 'quiet']} disabled={busy} onclick={() => run('revert', pick, key)}
      >{confirming === key ? `Really ${actions.revert.label.toLowerCase()}?` : `${actions.revert.label} ${noun}`}</button
    >
  {/if}
{/snippet}

<style>
  .split {
    display: flex;
    flex-direction: column;
    min-height: 0;
    font-size: calc(13px * var(--code-scale));
    tab-size: 4;
    height: 100%;
  }

  /* Without the ribbon, MergeView scrolls both sides as one, in what's left over the bar. */
  .merge {
    flex: 1;
    min-height: 0;
  }

  /* As the unified view's bar for selected lines. */
  .stagebar {
    display: flex;
    gap: 8px;
    align-items: center;
    padding: 8px 12px;
    background: var(--paper-warm);
    border-top: 1px solid var(--paper-edge);
    font-family: var(--font-ui);
    font-size: calc(14px * var(--ui-scale));
  }

  .stagebar .what {
    flex: 1;
  }

  .heads {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 76px minmax(0, 1fr);
    background: var(--paper-warm);
    border-bottom: 1px solid var(--paper-edge);
    color: var(--ink-mute);
    font-family: var(--font-ui);
    font-size: calc(13px * var(--ui-scale));
  }

  .head {
    padding: 6px 14px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rnav {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
  }

  .nav-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 22px;
    border: 1px solid var(--paper-edge);
    border-radius: 6px;
    background: var(--paper);
    color: var(--ink-soft);
    cursor: pointer;
  }

  .nav-btn:hover:not(:disabled) {
    color: var(--ink);
    border-color: var(--ink-faint);
  }

  .nav-btn:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .up,
  .down {
    display: inline-flex;
  }

  /* The chevron points down. */
  .up {
    transform: rotate(180deg);
  }

  .panes {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 76px minmax(0, 1fr);
  }

  .pane {
    min-width: 0;
    min-height: 0;
  }

  .pane :global(.cm-editor) {
    height: 100%;
  }

  .gap {
    width: 76px;
    height: 100%;
    background: color-mix(in srgb, var(--paper) 86%, black);
    border-left: 1px solid var(--paper-edge);
    border-right: 1px solid var(--paper-edge);
    box-sizing: border-box;
    overflow: hidden;
  }

  .gap .from {
    stop-color: color-mix(in srgb, var(--diff-del) 34%, transparent);
  }

  .gap .to {
    stop-color: color-mix(in srgb, var(--diff-add) 34%, transparent);
  }

  .band .edge {
    fill: none;
    stroke-width: 1;
  }

  .band.change .edge {
    stroke: color-mix(in srgb, var(--diff-format) 55%, transparent);
  }

  .band.add .fill {
    fill: color-mix(in srgb, var(--diff-add) 30%, transparent);
  }

  .band.add .edge {
    stroke: color-mix(in srgb, var(--diff-add) 85%, transparent);
  }

  .band.del .fill {
    fill: color-mix(in srgb, var(--diff-del) 30%, transparent);
  }

  .band.del .edge {
    stroke: color-mix(in srgb, var(--diff-del) 85%, transparent);
  }

  /* A rename is ochre; formatting is barely there, outlined in dashes. */
  .band.rename .fill {
    fill: color-mix(in srgb, var(--diff-rename) 28%, transparent);
  }

  .band.rename .edge {
    stroke: color-mix(in srgb, var(--diff-rename) 85%, transparent);
  }

  .band.format .fill {
    fill: color-mix(in srgb, var(--diff-format) 8%, transparent);
  }

  .band.format .edge {
    stroke: color-mix(in srgb, var(--diff-format) 65%, transparent);
    stroke-dasharray: 3 3;
  }

  /* Moves cycle teal, plum, sepia and ochre, never the add or delete colours; so do renames,
     starting from ochre. */
  .split :global(.t0),
  .split :global(.r0) {
    --tone: var(--diff-move-0);
  }

  .split :global(.t1),
  .split :global(.r1) {
    --tone: var(--diff-move-1);
  }

  .split :global(.t2),
  .split :global(.r2) {
    --tone: var(--diff-move-2);
  }

  .split :global(.t3),
  .split :global(.r3) {
    --tone: var(--diff-move-3);
  }

  .band.move .fill {
    fill: color-mix(in srgb, var(--tone, var(--diff-move-0)) 26%, transparent);
  }

  .band.move .edge {
    stroke: var(--tone, var(--diff-move-0));
  }

  .band.current .edge {
    stroke: var(--ink);
    stroke-width: 1.8;
  }

  .merge :global(.cm-mergeView) {
    height: 100%;
  }

  /* A history search's text, marked as Find marks it in a file: over whatever else it is. */
  .split :global(.found) {
    border-radius: 2px;
    box-shadow: 0 0 0 1px var(--highlight);
    background: var(--highlight);
  }

  .split :global(.cm-editor) {
    background: var(--paper);
    color: var(--ink);
  }

  .split :global(.cm-gutters) {
    background: var(--paper-warm);
    color: var(--ink-faint);
    border-right: 1px solid var(--paper-edge);
  }

  .split :global(.cm-content) {
    font-family: var(--font-code);
  }

  /* The lines and words come from the Go diff (sideMarks), not MergeView's own. */
  .split :global(.cm-changedLine),
  .split :global(.cm-changedText) {
    background: none;
  }

  .split :global(.cm-del) {
    background: var(--diff-del-wash);
  }

  .split :global(.cm-add) {
    background: var(--diff-add-wash);
  }

  .split :global(.cm-moved) {
    background: color-mix(in srgb, var(--tone, var(--diff-move-0)) 12%, transparent);
  }

  /* A token that moved within its change, such as a reordered argument. */
  .split :global(.cm-word-move) {
    background: color-mix(in srgb, var(--diff-move-0) 14%, transparent);
    border-radius: 2px;
    outline: 1px solid var(--diff-move-0);
    outline-offset: -1px;
  }

  .split :global(.cm-format) {
    box-shadow: inset 3px 0 0 color-mix(in srgb, var(--diff-format) 50%, transparent);
  }

  .split :global(.cm-rename) {
    background: color-mix(in srgb, var(--diff-rename) 9%, transparent);
  }

  .split :global(.cm-word-format) {
    text-decoration: underline dotted var(--diff-format);
    text-underline-offset: 4px;
  }

  .split :global(.cm-word-rename) {
    background: color-mix(in srgb, var(--tone, var(--diff-rename)) 14%, transparent);
    border-radius: 2px;
    outline: 1px dashed var(--tone, var(--diff-rename));
    outline-offset: -1px;
    cursor: pointer;
  }

  .split :global(.cm-word-rename.cm-hot) {
    background: color-mix(in srgb, var(--tone, var(--diff-rename)) 14%, transparent);
    outline: 2px solid var(--tone, var(--diff-rename));
  }

  .split :global(.cm-block-note) {
    padding-left: 12px;
    color: var(--ink-mute);
    font-family: var(--font-ui);
    font-style: italic;
    font-size: calc(12px * var(--ui-scale));
    user-select: none;
  }

  .split :global(.cm-block-note-rename) {
    color: var(--diff-rename);
  }

  .split :global(.cm-word-del) {
    background: var(--diff-del-mark);
    border-radius: 2px;
    text-decoration: underline 2px var(--diff-del);
    text-underline-offset: 3px;
    text-decoration-skip-ink: none;
  }

  .split :global(.cm-word-add) {
    background: var(--diff-add-mark);
    border-radius: 2px;
    text-decoration: underline 2px var(--diff-add);
    text-underline-offset: 3px;
    text-decoration-skip-ink: none;
  }

  .split :global(.cm-current) {
    box-shadow: inset 3px 0 0 var(--diff-current);
  }

  .split :global(.cm-note-link) {
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .split :global(.cm-note-link:hover) {
    text-decoration: underline;
  }

  .split :global(.cm-compare) {
    margin-left: 10px;
    font-style: normal;
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .split :global(.cm-move-note) {
    padding-left: 12px;
    color: var(--tone, var(--diff-move-0));
    font-family: var(--font-ui);
    font-style: italic;
    font-size: calc(12px * var(--ui-scale));
    user-select: none;
  }

  .split :global(.cm-collapsedLines) {
    background: var(--paper-warm);
    color: var(--ink-mute);
    font-family: var(--font-ui);
    font-style: italic;
  }

  .split :global(.cm-selectionBackground) {
    background: var(--selection) !important;
  }
</style>
