<script lang="ts">
  // A parsed JSON, YAML or TOML value drawn as boxes of keys and values (diagram.ts), shown as
  // an image like every Mermaid drawing (mermaidDraw.ts), in a stage that scrolls. It opens
  // fitted to the stage; the wheel and scrollbars scroll, Ctrl or ⌘ with the wheel (or a pinch)
  // zooms, a drag pans, and Levels folds the boxes deeper than a level. Rows the search finds are
  // painted teal and rows changed since the version before rose, their boxes kept open.
  import { tick, untrack, type Snippet } from 'svelte'
  import { drawMermaid, svgAddress } from '../../markdown/mermaidDraw'
  import { mermaidProblem } from '../../markdown/mermaidError'
  import { LookAt } from '../../markdown/diagramLook.svelte'
  import { boxesAbove, changesBetween, deepest, diagramText, drawable, drawingSummary, markStatements, matching, MAX_ROWS, MAX_TEXT, MAX_ZOOM, MIN_ZOOM, openingLevel, openingScale, pruned, rowsAt, rowsDrawn, shapeOf, sizeOf } from './diagram'

  let {
    value,
    path,
    lead,
    query = '',
    before,
  }: {
    value: unknown
    path: string
    /** What the bar starts with, such as the Tree | Diagram switch and the search box. */
    lead?: Snippet
    /** The search's text: rows holding it are painted. */
    query?: string
    /** The same file's data in the version before, when there is one: what changed is painted. */
    before?: unknown
  } = $props()

  let shape = $derived(shapeOf(value))
  let opening = $derived(openingLevel(shape))
  // A level picked for this value; a new value starts again from where it opens.
  // Raw: a deep $state would hold a proxy of the value, never equal to the value itself.
  let picked = $state.raw<{ value: unknown; level: number | null } | null>(null)
  let level = $derived(picked && picked.value === value ? picked.level : opening)
  let bottom = $derived(deepest(shape))

  const setLevel = (l: number | null) => (picked = { value, level: l })
  // Levels are as Mermaid counts them, the top box being 0; the bar shows them from 1. null is
  // every level, and undefined below means there's no such step.
  /** One level fewer: from everything, the one above the deepest. */
  let fewer = $derived<number | null | undefined>(level === null ? (bottom > 0 ? bottom - 1 : undefined) : level > 0 ? level - 1 : undefined)
  /** One level more: past the deepest is everything. */
  let more = $derived<number | null | undefined>(level === null || level === -1 ? undefined : level + 1 >= bottom ? null : level + 1)
  let canMore = $derived(more !== undefined && drawable(shape, more))

  // The search redraws once typing pauses, not at every key.
  let searched = $state('')
  $effect(() => {
    const q = query
    const t = setTimeout(() => (searched = q), q ? 250 : 0)
    return () => clearTimeout(t)
  })
  let matches = $derived(matching(value, searched))

  let showChanges = $state(true)
  let changes = $derived(before === undefined ? null : changesBetween(before, value))
  let changeMarks = $derived(showChanges && changes ? [...changes.changed, ...changes.added] : [])
  let changeText = $derived.by(() => {
    if (!changes) return ''
    const parts = [
      [changes.changed.length, 'changed'],
      [changes.added.length, 'added'],
      [changes.removed, 'removed'],
    ].filter(([n]) => n) as [number, string][]
    return parts.length ? parts.map(([n, w]) => `${n.toLocaleString()} ${w}`).join(' · ') : 'No changes to the data'
  })

  // The boxes above a painted row stay open past the level, unless that would draw too much:
  // then the rows in view are painted and the bar says some are folded away.
  let wanted = $derived(level === null || level === -1 ? new Set<string>() : boxesAbove([...changeMarks, ...matches]))
  let fits = $derived(wanted.size === 0 || rowsDrawn(value, level, wanted) <= MAX_ROWS)
  let open = $derived(fits ? wanted : new Set<string>())

  let root = $state<HTMLElement>()
  // The app's colours where the diagram sits; a new theme draws it again.
  const looks = new LookAt(() => root)

  let src = $state('')
  let size = $state({ width: 0, height: 0 })
  let error = $state('')
  let drawing = $state(false)

  // The value and level last placed: painting rows redraws without moving the view.
  let placedFor: { value: unknown; level: number | null } | null = null
  let seq = 0
  $effect(() => {
    const v = value
    const l = level
    const look = looks.current
    if (!look) return
    const statements = markStatements(changeMarks, matches, open, look.paint)
    const kept = open
    const mine = ++seq
    error = ''
    if (l === -1) {
      src = ''
      return
    }
    drawing = true
    void (async () => {
      try {
        const text = diagramText(pruned(v, l, kept), statements)
        if (text.length > MAX_TEXT) throw new Error('This file is too long to draw.')
        const svg = await drawMermaid(text, { look, maxTextSize: MAX_TEXT, json: l === null ? { useMaxWidth: false } : { useMaxWidth: false, collapseDepth: l } })
        if (mine !== seq) return
        size = sizeOf(svg)
        src = svgAddress(svg)
        if (!placedFor || placedFor.value !== v || placedFor.level !== l) void place()
        placedFor = { value: v, level: l }
      } catch (e) {
        if (mine === seq) {
          src = ''
          error = mermaidProblem(e)
        }
      } finally {
        if (mine === seq) drawing = false
      }
    })()
  })

  // The drawing's scale in the stage, which scrolls when the drawing is bigger than it.
  let stage = $state<HTMLDivElement>()
  let img = $state<HTMLImageElement>()
  let width = $state(800)
  let height = $state(480)
  let scale = $state(1)
  // Until the reader zooms or scrolls, the drawing keeps to how it opened as the stage resizes.
  let auto = true
  const PAD = 12

  const fitScale = () => Math.min(1, (width - 2 * PAD) / Math.max(1, size.width), (height - 2 * PAD) / Math.max(1, size.height))

  /** How a drawing opens: all of it in view, unless that would make its text too small to
   * read. Then it opens at the smallest readable size, scrolled to the top box, which a drawing
   * from left to right has at its left, halfway down. */
  async function place() {
    auto = true
    scale = openingScale(fitScale())
    await tick()
    if (stage) {
      stage.scrollLeft = 0
      stage.scrollTop = (stage.scrollHeight - stage.clientHeight) / 2
    }
  }
  /** All of it in view, centred. */
  function fit() {
    auto = true
    scale = fitScale()
  }
  /** Zooms keeping the point under the pointer (or the stage's middle) where it is. */
  async function zoomTo(next: number, at?: { x: number; y: number }) {
    if (!stage || !img) return
    auto = false
    const box = stage.getBoundingClientRect()
    const p = at ?? { x: box.left + box.width / 2, y: box.top + box.height / 2 }
    const before = img.getBoundingClientRect()
    const fx = (p.x - before.left) / before.width
    const fy = (p.y - before.top) / before.height
    scale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next))
    await tick()
    const after = img.getBoundingClientRect()
    stage.scrollLeft += after.left + fx * after.width - p.x
    stage.scrollTop += after.top + fy * after.height - p.y
  }
  const zoomBy = (factor: number) => void zoomTo(scale * factor)

  // The stage resized (a panel put away, the window made bigger): open again to the new room.
  $effect(() => {
    void width
    void height
    untrack(() => {
      if (auto && src) void place()
    })
  })

  function onWheel(e: WheelEvent) {
    // A plain wheel scrolls, as anywhere else. A pinch on a trackpad comes as the wheel with Ctrl.
    if (!e.ctrlKey && !e.metaKey) {
      auto = false
      return
    }
    e.preventDefault()
    void zoomTo(scale * Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)), { x: e.clientX, y: e.clientY })
  }
  $effect(() => {
    const el = stage
    if (!el) return
    // Not passive, so Ctrl with the wheel zooms the drawing rather than the whole window.
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  })

  let drag: { x: number; y: number; left: number; top: number } | null = null
  function down(e: PointerEvent) {
    const el = stage!
    // A touch scrolls by itself; a press on a scrollbar is the scrollbar's.
    const box = el.getBoundingClientRect()
    if (e.button !== 0 || e.pointerType !== 'mouse' || e.clientX - box.left >= el.clientLeft + el.clientWidth || e.clientY - box.top >= el.clientTop + el.clientHeight) return
    drag = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop }
    el.setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent) {
    if (!drag || !stage) return
    auto = false
    stage.scrollLeft = drag.left - (e.clientX - drag.x)
    stage.scrollTop = drag.top - (e.clientY - drag.y)
  }
  function onKey(e: KeyboardEvent) {
    const scroll = (dx: number, dy: number) => {
      auto = false
      stage?.scrollBy({ left: dx * width * 0.15, top: dy * height * 0.15 })
    }
    const keys: Record<string, () => void> = {
      '+': () => zoomBy(1.25),
      '=': () => zoomBy(1.25),
      '-': () => zoomBy(0.8),
      '0': fit,
      ArrowLeft: () => scroll(-1, 0),
      ArrowRight: () => scroll(1, 0),
      ArrowUp: () => scroll(0, -1),
      ArrowDown: () => scroll(0, 1),
    }
    if (!keys[e.key] || e.ctrlKey || e.metaKey || e.altKey) return
    e.preventDefault()
    keys[e.key]()
  }

    let levelText = $derived(level === null ? 'All' : String(level + 1))
</script>

<div class="diagram" bind:this={root}>
  <div class="bar">
    {@render lead?.()}
    <span class="levels" role="group" aria-label="Levels">
      Levels
      <button class="btn sm quiet" onclick={() => fewer !== undefined && setLevel(fewer)} disabled={fewer === undefined} aria-label="Fewer levels">−</button>
      <span class="level" aria-live="polite" aria-label="Showing {level === null ? 'every level' : `${levelText} ${levelText === '1' ? 'level' : 'levels'}`}">{level === -1 ? '–' : levelText}</span>
      <button
        class="btn sm quiet"
        onclick={() => more !== undefined && setLevel(more)}
        disabled={!canMore}
        aria-label="More levels"
        title={more !== undefined && !canMore ? `More than ${MAX_ROWS.toLocaleString()} rows: too many to draw` : undefined}>+</button
      >
    </span>
    <span class="levels" role="group" aria-label="Zoom">
      Zoom
      <button class="btn sm quiet" onclick={() => zoomBy(0.8)} disabled={!src || scale <= MIN_ZOOM} aria-label="Zoom out">−</button>
      <span class="level zoom" aria-live="polite">{Math.round(scale * 100)}%</span>
      <button class="btn sm quiet" onclick={() => zoomBy(1.25)} disabled={!src || scale >= MAX_ZOOM} aria-label="Zoom in">+</button>
    </span>
    <button class="btn sm quiet" onclick={fit} disabled={!src} title="All of it in view">Fit</button>
    {#if changes}
      <button class="btn sm quiet" aria-pressed={showChanges} onclick={() => (showChanges = !showChanges)} title="Paint the rows this version changed or added">Changes</button>
      <span class="said"><span class="swatch changed" aria-hidden="true"></span>{changeText}</span>
    {/if}
    {#if searched.trim()}
      <span class="said"><span class="swatch match" aria-hidden="true"></span>{matches.length.toLocaleString()} {matches.length === 1 ? 'match' : 'matches'}</span>
    {/if}
    {#if !fits}<span class="said folded">Some are in folded boxes: more levels to see them</span>{/if}
    {#if level !== -1}<span class="meta">{drawingSummary(shape, level)}{drawing ? ' · drawing…' : ''}</span>{/if}
  </div>

  {#if level === -1}
    <p class="problem" role="alert">
      Too big to draw: the top box alone has {rowsAt(shape, 0).toLocaleString()} rows, and a drawing holds {MAX_ROWS.toLocaleString()} at most. Tree shows all of it.
    </p>
  {:else if error}
    <p class="problem" role="alert">Couldn't draw this file: {error}. Tree shows all of it.</p>
  {:else}
    <!-- The drawing takes the arrow keys, plus and minus itself, as role="application" says;
         Svelte's checker counts that role as non-interactive. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div
      class="stage"
      bind:this={stage}
      bind:clientWidth={width}
      bind:clientHeight={height}
      role="application"
      aria-roledescription="diagram"
      aria-label="{path} as boxes of keys and values. Arrow keys scroll, plus and minus zoom, 0 fits."
      tabindex="0"
      onpointerdown={down}
      onpointermove={move}
      onpointerup={() => (drag = null)}
      onpointercancel={() => (drag = null)}
      onkeydown={onKey}
    >
      {#if src}
        <!-- Drawn at its scale, not transformed, so the image stays sharp and the stage's
             scrollbars know its size. -->
        <div class="canvas" style:padding="{PAD}px">
          <img bind:this={img} {src} alt="{path} drawn as boxes of keys and values" draggable="false" width={Math.max(1, Math.round(size.width * scale))} height={Math.max(1, Math.round(size.height * scale))} />
        </div>
      {:else}
        <p class="muted drawing">Drawing…</p>
      {/if}
    </div>
  {/if}
</div>

<style>
  .diagram {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
  }

  .levels {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--ink-soft);
  }

  .level {
    min-width: 2.5em;
    text-align: center;
    font-family: var(--font-mono);
  }

  .said {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--ink-soft);
    font-size: calc(12px * var(--ui-scale));
  }

  .folded {
    color: var(--ink-mute);
  }

  .swatch {
    width: 10px;
    height: 10px;
    border-radius: 2px;
  }

  .swatch.changed {
    background: var(--link);
  }

  .swatch.match {
    background: var(--accent-a);
  }

  .meta {
    margin-left: auto;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-mute);
  }

  .stage {
    position: relative;
    height: max(360px, calc(100 * var(--vh) - 260px));
    border: 1px solid var(--paper-edge);
    border-radius: var(--r-sm);
    background: var(--paper);
    overflow: auto;
    cursor: grab;
    outline: none;
  }

  .stage:focus-visible {
    outline: 2px solid var(--link);
    outline-offset: -2px;
  }

  /* Centres a drawing smaller than the stage; auto margins give way when it's bigger, so every
     part of it can be scrolled to. */
  .canvas {
    display: flex;
    box-sizing: border-box;
    width: max-content;
    min-width: 100%;
    min-height: 100%;
  }

  img {
    display: block;
    flex: none;
    margin: auto;
    max-width: none;
    user-select: none;
  }

  .zoom {
    min-width: 3.5em;
  }

  .drawing {
    padding: 12px;
  }

  .problem {
    color: var(--danger);
  }
</style>
