<script lang="ts">
  // A parsed JSON, YAML or TOML value drawn as boxes of keys and values (diagram.ts), shown as
  // an image like every Mermaid drawing (mermaidDraw.ts). The wheel zooms, a drag pans, Fit
  // shows it all, and Levels folds the boxes deeper than a level.
  import type { Snippet } from 'svelte'
  import { drawMermaid, svgAddress } from '../../markdown/mermaidDraw'
  import { mermaidProblem } from '../../markdown/mermaidError'
  import { theme } from '../../theme.svelte'
  import { deepest, diagramText, drawable, drawingSummary, MAX_ROWS, MAX_TEXT, openingLevel, pruned, rowsAt, shapeOf, sizeOf } from './diagram'

  /** lead: what the bar starts with, such as the Tree | Diagram switch. */
  let { value, path, lead }: { value: unknown; path: string; lead?: Snippet } = $props()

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

  let src = $state('')
  let size = $state({ width: 0, height: 0 })
  let error = $state('')
  let drawing = $state(false)

  let seq = 0
  $effect(() => {
    const v = value
    const l = level
    const dark = theme.resolved === 'dark'
    const mine = ++seq
    error = ''
    if (l === -1) {
      src = ''
      return
    }
    drawing = true
    void (async () => {
      try {
        const text = diagramText(pruned(v, l))
        if (text.length > MAX_TEXT) throw new Error('This file is too long to draw.')
        const svg = await drawMermaid(text, { dark, maxTextSize: MAX_TEXT, json: l === null ? { useMaxWidth: false } : { useMaxWidth: false, collapseDepth: l } })
        if (mine !== seq) return
        size = sizeOf(svg)
        src = svgAddress(svg)
        place()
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

  // Where the drawing sits in the stage: its top left corner and its scale.
  let stage = $state<HTMLDivElement>()
  let width = $state(800)
  let height = $state(480)
  let view = $state({ x: 0, y: 0, scale: 1 })
  const PAD = 12

  /** A new drawing starts at the top left, as wide as the stage at most. */
  function place() {
    view = { x: PAD, y: PAD, scale: Math.min(1, (width - 2 * PAD) / Math.max(1, size.width)) }
  }
  /** All of it in view, centred. */
  function fit() {
    const scale = Math.min(1, (width - 2 * PAD) / Math.max(1, size.width), (height - 2 * PAD) / Math.max(1, size.height))
    view = { x: (width - size.width * scale) / 2, y: (height - size.height * scale) / 2, scale }
  }
  function zoomAt(factor: number, at: [number, number]) {
    const scale = Math.min(4, Math.max(0.02, view.scale * factor))
    const k = scale / view.scale
    view = { x: at[0] - (at[0] - view.x) * k, y: at[1] - (at[1] - view.y) * k, scale }
  }
  const middle = (): [number, number] => [width / 2, height / 2]
  function onWheel(e: WheelEvent) {
    e.preventDefault()
    const r = stage!.getBoundingClientRect()
    zoomAt(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)), [e.clientX - r.left, e.clientY - r.top])
  }
  $effect(() => {
    const el = stage
    if (!el) return
    // Not passive: the wheel is taken, so the page doesn't scroll as the drawing zooms.
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  })
  let drag: { x: number; y: number; view: typeof view } | null = null
  function down(e: PointerEvent) {
    if (e.button !== 0) return
    drag = { x: e.clientX, y: e.clientY, view }
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent) {
    if (drag) view = { ...drag.view, x: drag.view.x + e.clientX - drag.x, y: drag.view.y + e.clientY - drag.y }
  }
  function onKey(e: KeyboardEvent) {
    const pan = (dx: number, dy: number) => (view = { ...view, x: view.x - dx * width * 0.15, y: view.y - dy * height * 0.15 })
    const keys: Record<string, () => void> = {
      '+': () => zoomAt(1 / 0.8, middle()),
      '=': () => zoomAt(1 / 0.8, middle()),
      '-': () => zoomAt(0.8, middle()),
      '0': fit,
      ArrowLeft: () => pan(-1, 0),
      ArrowRight: () => pan(1, 0),
      ArrowUp: () => pan(0, -1),
      ArrowDown: () => pan(0, 1),
    }
    if (!keys[e.key]) return
    e.preventDefault()
    keys[e.key]()
  }

  let levelText = $derived(level === null ? 'All' : String(level + 1))
</script>

<div class="diagram">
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
    <button class="btn sm quiet" onclick={fit} disabled={!src}>Fit</button>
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
      aria-label="{path} as boxes of keys and values. Arrow keys pan, plus and minus zoom, 0 fits."
      tabindex="0"
      onpointerdown={down}
      onpointermove={move}
      onpointerup={() => (drag = null)}
      onpointercancel={() => (drag = null)}
      onkeydown={onKey}
    >
      {#if src}
        <img
          {src}
          alt="{path} drawn as boxes of keys and values"
          draggable="false"
          width={size.width}
          height={size.height}
          style:transform="translate({view.x}px, {view.y}px) scale({view.scale})"
        />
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
    overflow: hidden;
    cursor: grab;
    touch-action: none;
    outline: none;
  }

  .stage:focus-visible {
    outline: 2px solid var(--link);
    outline-offset: -2px;
  }

  img {
    position: absolute;
    top: 0;
    left: 0;
    max-width: none;
    transform-origin: 0 0;
    user-select: none;
  }

  .drawing {
    padding: 12px;
  }

  .problem {
    color: var(--danger);
  }
</style>
