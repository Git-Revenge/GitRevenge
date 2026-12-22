<script lang="ts">
  // A parsed JSON, YAML or TOML value drawn as boxes of keys and values (diagram.ts), shown as
  // an image like every Mermaid drawing (mermaidDraw.ts), in a stage that scrolls. It opens
  // fitted to the stage; the wheel and scrollbars scroll, Ctrl or ⌘ with the wheel (or a pinch)
  // zooms, a drag pans, and Levels folds the boxes deeper than a level. Rows the search finds are
  // painted teal, their boxes kept open. With Changes on, what this version changed is marked
  // and what it took out is drawn where it was (changes.ts); off, only the latest is drawn.
  import { tick, untrack, type Snippet } from 'svelte'
  import { drawMermaid, svgAddress } from '../../markdown/mermaidDraw'
  import { mermaidProblem } from '../../markdown/mermaidError'
  import { LookAt } from '../../markdown/diagramLook.svelte'
  import type { MenuItem } from '../../ContextMenu.svelte'
  import Icon from '../../ui/Icon.svelte'
  import { roving } from '../../ui/roving'
  import Stepper from '../../ui/Stepper.svelte'
  import { compare, corrected } from './changes'
  import { boxesAbove, deepest, diagramText, drawable, drawingSummary, markStatements, matching, MAX_ROWS, MAX_TEXT, MAX_ZOOM, MIN_ZOOM, openingLevel, openingScale, pruned, rowsAt, rowsDrawn, shapeOf, sizeOf } from './diagram'

  let {
    value,
    path,
    lead,
    query = '',
    before,
    found = $bindable(),
  }: {
    value: unknown
    path: string
    /** What the bar starts with, such as the Tree | Diagram switch and the search box. */
    lead?: Snippet
    /** The search's text: rows holding it are painted. */
    query?: string
    /** The same file's data in the version before, when there is one: what changed is painted. */
    before?: unknown
    /** How many rows the search finds in what's drawn; undefined until it has looked. */
    found?: number
  } = $props()

  let showChanges = $state(true)
  let whole = $derived(before === undefined ? null : compare(before, value))
  // The rows taken out are left out when they alone would make it too big to draw at all.
  let changes = $derived(whole?.removedCount && openingLevel(shapeOf(whole.value)) === -1 && openingLevel(shapeOf(value)) !== -1 ? compare(before, value, false) : whole)
  let marked = $derived(showChanges ? changes : null)
  /** What's drawn: the latest, with what changed since the version before when that's on. */
  let shownValue = $derived(marked ? marked.value : value)

  let shape = $derived(shapeOf(shownValue))
  let opening = $derived(openingLevel(shape))
  // A level picked for this value; a new value starts again from where it opens.
  // Raw: a deep $state would hold a proxy of the value, never equal to the value itself.
  let picked = $state.raw<{ value: unknown; level: number | null } | null>(null)
  let bottom = $derived(deepest(shape))
  // Turning Changes on or off keeps the level, if what's then drawn has it and it can be drawn.
  let level = $derived.by(() => {
    if (!picked || picked.value !== value) return opening
    const l = picked.level !== null && picked.level >= bottom ? null : picked.level
    return drawable(shape, l) ? l : opening
  })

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
  let matches = $derived(matching(shownValue, searched))
  $effect(() => {
    found = searched === query ? matches.length : undefined
  })

  let changeMarks = $derived(marked ? [...marked.changed, ...marked.added, ...marked.removed] : [])
  let changeText = $derived.by(() => {
    if (!changes) return ''
    const parts = [
      [changes.changed.length, 'changed'],
      [changes.added.length, 'added'],
      [changes.removedCount, changes === whole ? 'removed' : 'removed, too many to draw'],
    ].filter(([n]) => n) as [number, string][]
    return parts.length ? parts.map(([n, w]) => `${n.toLocaleString()} ${w}`).join(' · ') : 'No changes to the data'
  })

  // The boxes above a painted row stay open past the level, unless that would draw too much:
  // then the rows in view are painted and the bar says some are folded away.
  let wanted = $derived(level === null || level === -1 ? new Set<string>() : boxesAbove([...changeMarks, ...matches]))
  let fits = $derived(wanted.size === 0 || rowsDrawn(shownValue, level, wanted) <= MAX_ROWS)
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
    const drawn = shownValue
    const marks = marked
    const l = level
    const look = looks.current
    if (!look) return
    const statements = markStatements(marks, matches, open, look.paint)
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
        const text = diagramText(pruned(drawn, l, kept), statements)
        if (text.length > MAX_TEXT) throw new Error('This file is too long to draw.')
        const made = await drawMermaid(text, { look, maxTextSize: MAX_TEXT, json: l === null ? { useMaxWidth: false } : { useMaxWidth: false, collapseDepth: l } })
        if (mine !== seq) return
        const svg = marks ? corrected(made, marks, look.paint.removed.mute) : made
        const wasFitted = fitted
        size = sizeOf(svg)
        src = svgAddress(svg)
        if (!placedFor || placedFor.value !== v || placedFor.level !== l) void place()
        // Rows drawn in or left out change its size: a drawing all in view stays so.
        else if (wasFitted) scale = fitScale()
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
      '[': () => fewer !== undefined && setLevel(fewer),
      ']': () => more !== undefined && canMore && setLevel(more),
      ArrowLeft: () => scroll(-1, 0),
      ArrowRight: () => scroll(1, 0),
      ArrowUp: () => scroll(0, -1),
      ArrowDown: () => scroll(0, 1),
    }
    if (!keys[e.key] || e.ctrlKey || e.metaKey || e.altKey) return
    e.preventDefault()
    keys[e.key]()
  }

  // The bar (#1395). Levels show from 1; there are bottom + 1 of them, the last being all.
  const levelsWord = (n: number) => (n === 1 ? '1 level' : `${n.toLocaleString()} levels`)
  let count = $derived(bottom + 1)
  let levelText = $derived(level === -1 ? '–' : level === null ? (count === 1 ? '1 of 1' : `All ${count}`) : `${level + 1} of ${count}`)
  let levelSaid = $derived(level === -1 ? 'none can be drawn' : level === null ? `all ${count}` : `${level + 1} of ${count}`)
  let fewerOff = $derived<string | false>(level === -1 ? 'The top box alone has too many rows to draw' : fewer === undefined ? 'Only the top box is showing' : false)
  let moreOff = $derived.by<string | false>(() => {
    if (level === -1) return 'The top box alone has too many rows to draw'
    if (more === undefined) return 'Every level is showing'
    if (canMore) return false
    return `${more === null ? 'Every level' : levelsWord(more + 1)} would draw ${rowsAt(shape, more).toLocaleString()} rows, and a drawing holds ${MAX_ROWS.toLocaleString()}. Tree shows all of it.`
  })
  function levelItems(): MenuItem[] {
    const choices: (number | null)[] = [...Array.from({ length: bottom }, (_, i) => i), null]
    return choices.map((l) => {
      const ok = drawable(shape, l)
      return {
        label: l === null ? (count === 1 ? '1 level' : `All ${count} levels`) : levelsWord(l + 1),
        hint: ok ? drawingSummary(shape, l) : `Too many to draw: ${rowsAt(shape, l).toLocaleString()} rows`,
        disabled: !ok,
        checked: level === l,
        run: () => {
          setLevel(l)
        },
      }
    })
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

  // Rows marked (changed or found) that a level folds away and keeping their boxes open would
  // draw too much: a button opens enough levels, if that can be drawn.
  let folded = $derived.by(() => {
    if (fits || level === null || level === -1) return null
    const lvl = level
    const found = new Set(matches)
    const hidden = [...changeMarks, ...matches].filter((m) => m.boxes.length > lvl)
    if (!hidden.length) return null
    const finds = hidden.filter((m) => found.has(m)).length
    const word = finds === hidden.length ? ['match', 'matches'] : finds === 0 ? ['change', 'changes'] : ['row', 'rows']
    const what = `${hidden.length.toLocaleString()} ${hidden.length === 1 ? word[0] : word[1]}`
    let to: number | null = hidden.reduce((d, m) => Math.max(d, m.boxes.length), 0)
    for (; to > lvl; to--) if (drawable(shape, to >= bottom ? null : to)) break
    if (to <= lvl) return { what, to: undefined }
    return { what, to: to >= bottom ? null : to }
  })

  // Said once, after the last step has been drawn, rather than at each press.
  let said = $state('')
  $effect(() => {
    if (drawing || !src || level === -1) return
    const text = `${level === null ? 'All levels' : levelsWord(level + 1)}: ${drawingSummary(shape, level).replaceAll(' · ', ', ')}`
    const t = setTimeout(() => (said = text), 500)
    return () => clearTimeout(t)
  })
</script>

<div class="diagram" bind:this={root}>
  {#if lead}<div class="top">{@render lead()}</div>{/if}

  <div class="stage-frame">
    <div class="stage-head" role="toolbar" aria-label="Drawing" use:roving>
      <Stepper
        label="Levels"
        value={levelText}
        valueName="Levels: {levelSaid}. Choose a level"
        less={{ label: 'Fewer levels', key: '[', off: fewerOff, run: () => fewer !== undefined && setLevel(fewer) }}
        more={{ label: 'More levels', key: ']', off: moreOff, run: () => more !== undefined && setLevel(more) }}
        items={levelItems}
      />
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
      {#if changes}
        <span class="sep" aria-hidden="true"></span>
        <button class="changes" aria-pressed={showChanges} onclick={() => (showChanges = !showChanges)} title="Show what this version changed: changed rows are outlined, added ones washed, removed ones struck through">
          <span class="swatch" aria-hidden="true"></span>Changes <span class="counts" class:visually-hidden={width < 640}>{changeText}</span>
        </button>
      {/if}
      {#if folded?.to !== undefined}
        <button class="folded" onclick={() => folded?.to !== undefined && setLevel(folded.to)} aria-label="{folded.what} in folded boxes. Show {folded.to === null ? 'every level' : levelsWord(folded.to + 1)}">
          <Icon name="chevron" size={14} />{folded.what} folded · Show
        </button>
      {:else if folded}
        <span class="said">{folded.what} in boxes too deep to draw: Tree shows them</span>
      {/if}
      {#if level !== -1}<span class="summary">{drawingSummary(shape, level)}{drawing ? ' · drawing…' : ''}</span>{/if}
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
        aria-label="{path} as boxes of keys and values. Arrow keys scroll, plus and minus zoom, 0 fits, [ and ] show fewer or more levels."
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

  <span class="visually-hidden" aria-live="polite">{said}</span>
</div>

<style>
  .diagram {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
  }

  /* Changes carries its own key: a filled swatch while the rows are painted, an outline when not. */
  /* In a narrow panel the counts leave its face (visually-hidden) but stay in its name. */
  .changes {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: var(--btn-h-md);
    padding: 0 12px;
    background: none;
    border: none;
    border-radius: var(--r-md);
    color: var(--ink-soft);
    font-family: var(--font-ui);
    font-size: var(--btn-fs-sm);
    white-space: nowrap;
    transition: background-color var(--dur-quick);
  }

  .changes:hover {
    background: var(--wash-hover);
    color: var(--ink);
  }

  .changes[aria-pressed='true'] {
    background: var(--selected);
    color: var(--ink);
  }

  .swatch {
    width: 10px;
    height: 10px;
    border-radius: 3px;
    box-shadow: inset 0 0 0 1.5px var(--link);
  }

  .changes[aria-pressed='true'] .swatch {
    background: var(--link);
  }

  .counts {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-mute);
  }

  .folded {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: var(--btn-h-sm);
    padding: 0 10px;
    background: color-mix(in srgb, var(--accent-a) 14%, transparent);
    border: none;
    border-radius: 999px;
    color: var(--ink);
    font-family: var(--font-ui);
    font-size: var(--btn-fs-sm);
    white-space: nowrap;
  }

  .folded:hover {
    background: color-mix(in srgb, var(--accent-a) 22%, transparent);
  }

  .said {
    color: var(--ink-mute);
    font-size: calc(12px * var(--ui-scale));
  }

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
