<script lang="ts">
  // The stage a drawing sits in: an image like every Mermaid drawing (mermaidDraw.ts), in a box
  // that scrolls, under a header with its controls. It opens fitted to the stage; the wheel and
  // scrollbars scroll, Ctrl or ⌘ with the wheel (or a pinch) zooms, and a drag pans. The data
  // diagram and the drawings of jobs and services (#1386) are both in one.
  import { tick, type Snippet } from 'svelte'
  import { svgAddress } from '../../markdown/mermaidDraw'
  import type { MenuItem } from '../../ContextMenu.svelte'
  import Icon from '../../ui/Icon.svelte'
  import { roving } from '../../ui/roving'
  import Stepper from '../../ui/Stepper.svelte'
  import { MAX_ZOOM, MIN_ZOOM, openingScale, sizeOf } from './diagram'

  let {
    src = $bindable(''),
    label,
    alt,
    keys = {},
    problem = '',
    before,
    after,
  }: {
    /** The drawing as an address; "" while there's none. show() sets it. */
    src?: string
    /** What a screen reader calls the stage, with its keys. */
    label: string
    alt: string
    /** Keys the drawing takes besides the stage's own. */
    keys?: Record<string, () => unknown>
    /** Why there's nothing to draw, shown in place of the stage. */
    problem?: string
    /** Controls before Zoom, and after it with the stage's width. */
    before?: Snippet
    after?: Snippet<[number]>
  } = $props()

  let size = $state({ width: 0, height: 0 })

  /** Shows a drawing, given as SVG source. fresh places it as one just opened; otherwise the
   * view stays where it is. */
  export function show(svg: string, fresh: boolean) {
    const wasFitted = fitted
    size = sizeOf(svg)
    src = svgAddress(svg)
    if (fresh) void place()
    // Boxes drawn in or left out change its size: a drawing all in view stays so.
    else if (wasFitted) scale = fitScale()
  }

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
   * read. Then it opens at the smallest readable size, scrolled to where it starts, which a
   * drawing from left to right has at its left, halfway down. */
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

  // The stage resized (a panel put away, the window made bigger): open again to the new room, in
  // the next frame. Sized in this one, the drawing could add or take a scrollbar, and so resize
  // the stage while the browser is still telling of the first change, which WebKit reports as an
  // error ("ResizeObserver loop").
  $effect(() => {
    void width
    void height
    const frame = requestAnimationFrame(() => {
      if (auto && src) void place()
    })
    return () => cancelAnimationFrame(frame)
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
    const all: Record<string, () => void> = {
      '+': () => zoomBy(1.25),
      '=': () => zoomBy(1.25),
      '-': () => zoomBy(0.8),
      '0': fit,
      ...keys,
      ArrowLeft: () => scroll(-1, 0),
      ArrowRight: () => scroll(1, 0),
      ArrowUp: () => scroll(0, -1),
      ArrowDown: () => scroll(0, 1),
    }
    if (!all[e.key] || e.ctrlKey || e.metaKey || e.altKey) return
    e.preventDefault()
    all[e.key]()
  }

  let percent = $derived(Math.round(scale * 100))
  // Pressed while all of it is in view; a resize then fits it again.
  let fitted = $derived(!!src && Math.abs(scale - fitScale()) < 0.002)
  function zoomItems(): MenuItem[] {
    const at = (z: number) => !fitted && Math.abs(scale - z) < 0.005
    return [
      { label: 'Fit', hint: `All of it in view, ${Math.round(fitScale() * 100)}%`, checked: fitted, run: fit },
      { label: '50%', checked: at(0.5), run: () => void zoomTo(0.5) },
      { label: '100%', hint: 'Actual size', checked: at(1), run: () => void zoomTo(1) },
      { label: '200%', checked: at(2), run: () => void zoomTo(2) },
    ]
  }
</script>

<div class="stage-frame">
  <div class="stage-head" role="toolbar" aria-label="Drawing" {@attach roving}>
    {@render before?.()}
    <Stepper
      label="Zoom"
      value="{percent}%"
      valueName="Zoom: {percent} percent. Choose a zoom"
      less={{ label: 'Zoom out', key: '−', off: !src ? 'Nothing is drawn yet' : scale <= MIN_ZOOM ? 'Zoomed out as far as it goes' : false, run: () => zoomBy(0.8) }}
      more={{ label: 'Zoom in', key: '+', off: !src ? 'Nothing is drawn yet' : scale >= MAX_ZOOM ? 'Zoomed in as far as it goes' : false, run: () => zoomBy(1.25) }}
      items={zoomItems}
    >
      <button class="step" aria-label="Fit: all of it in view" aria-pressed={fitted} title="Fit (0)" disabled={!src} onclick={fit}><Icon name="fit" size={16} /></button>
    </Stepper>
    {@render after?.(width)}
  </div>

  {#if problem}
    <p class="problem" role="alert">{problem}</p>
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
      aria-label={label}
      tabindex="0"
      onpointerdown={down}
      onpointermove={move}
      onpointerup={() => (drag = null)}
      onpointercancel={() => (drag = null)}
      onkeydown={onKey}
    >
      {#if src}
        <!-- Drawn at its scale, not transformed, so the image stays sharp and the stage's
             scrollbars know its size. Rounded down: a pixel over would give a fitted drawing
             scrollbars. -->
        <div class="canvas" style:padding="{PAD}px">
          <img bind:this={img} {src} {alt} draggable="false" width={Math.max(1, Math.floor(size.width * scale))} height={Math.max(1, Math.floor(size.height * scale))} />
        </div>
      {:else}
        <p class="muted drawing">Drawing…</p>
      {/if}
    </div>
  {/if}
</div>

<style>
  .stage {
    position: relative;
    height: max(360px, calc(100 * var(--vh) - 300px));
    border-radius: 0 0 var(--r-md) var(--r-md);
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

  .drawing {
    padding: 12px;
  }

  .problem {
    margin: 0;
    padding: 16px;
    color: var(--danger);
  }
</style>
