<script lang="ts">
  // A parsed JSON, YAML or TOML value drawn as boxes of keys and values (diagram.ts), shown as
  // an image like every Mermaid drawing (mermaidDraw.ts), in a stage that scrolls. It opens
  // fitted to the stage; the wheel and scrollbars scroll, Ctrl or ⌘ with the wheel (or a pinch)
  // zooms, a drag pans, and Levels folds the boxes deeper than a level. Rows the search finds are
  // painted teal, their boxes kept open. With Changes on, what this version changed is marked
  // and what it took out is drawn where it was (changes.ts); off, only the latest is drawn.
  import type { Snippet } from 'svelte'
  import { drawMermaid } from '../../markdown/mermaidDraw'
  import { mermaidProblem } from '../../markdown/mermaidError'
  import { LookAt } from '../../markdown/diagramLook.svelte'
  import type { MenuItem } from '../../ContextMenu.svelte'
  import Icon from '../../ui/Icon.svelte'
  import Stepper from '../../ui/Stepper.svelte'
  import { compare, corrected } from './changes'
  import DrawingStage from './DrawingStage.svelte'
  import { boxesAbove, deepest, diagramText, drawable, drawingSummary, folding, markStatements, matching, MAX_ROWS, MAX_TEXT, openingLevel, rowsAt, rowsDrawn, shapeOf } from './diagram'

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

  let view = $state<DrawingStage>()
  let src = $state('')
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
    const hits = matches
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
        const folds = folding(drawn, l, kept)
        const text = diagramText(folds.value, markStatements(marks, hits, folds.folded, look.paint))
        if (text.length > MAX_TEXT) throw new Error('This file is too long to draw.')
        const made = await drawMermaid(text, { look, maxTextSize: MAX_TEXT, json: { useMaxWidth: false } })
        if (mine !== seq) return
        const svg = marks ? corrected(made, marks, look.paint.removed.mute) : made
        view?.show(svg, !placedFor || placedFor.value !== v || placedFor.level !== l)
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

  <DrawingStage
    bind:this={view}
    bind:src
    label="{path} as boxes of keys and values. Arrow keys scroll, plus and minus zoom, 0 fits, [ and ] show fewer or more levels."
    alt="{path} drawn as boxes of keys and values"
    keys={{ '[': () => fewer !== undefined && setLevel(fewer), ']': () => more !== undefined && canMore && setLevel(more) }}
    problem={level === -1 ? `Too big to draw: the top box alone has ${rowsAt(shape, 0).toLocaleString()} rows, and a drawing holds ${MAX_ROWS.toLocaleString()} at most. Tree shows all of it.` : error ? `Couldn't draw this file: ${error}. Tree shows all of it.` : ''}
  >
    {#snippet before()}
      <Stepper
        label="Levels"
        value={levelText}
        valueName="Levels: {levelSaid}. Choose a level"
        less={{ label: 'Fewer levels', key: '[', off: fewerOff, run: () => fewer !== undefined && setLevel(fewer) }}
        more={{ label: 'More levels', key: ']', off: moreOff, run: () => more !== undefined && setLevel(more) }}
        items={levelItems}
      />
    {/snippet}
    {#snippet after(width)}
      {#if changes}
        <span class="sep" aria-hidden="true"></span>
        <button class="changes" aria-pressed={showChanges} onclick={() => (showChanges = !showChanges)} title="Show what this version changed: changed rows are outlined, added ones washed, removed ones struck through">
          <span class="swatch" aria-hidden="true"></span>Changes <span class={['counts', width < 640 && 'visually-hidden']}>{changeText}</span>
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
    {/snippet}
  </DrawingStage>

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
</style>
