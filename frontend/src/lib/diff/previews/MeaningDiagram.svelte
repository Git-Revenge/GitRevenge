<script lang="ts">
  // A workflow's jobs or a Compose file's services as boxes, with an arrow from each to the ones
  // that wait for it (meaning.ts), in the stage the data diagram has. Boxes the search finds are
  // painted teal. With Changes on, what this version changed is marked and what it took out is
  // drawn where it was; off, only the latest is drawn.
  import type { Snippet } from 'svelte'
  import { drawMermaid } from '../../markdown/mermaidDraw'
  import { mermaidProblem } from '../../markdown/mermaidError'
  import { LookAt } from '../../markdown/diagramLook.svelte'
  import { MAX_TEXT } from './diagram'
  import DrawingStage from './DrawingStage.svelte'
  import { boxesMatching, compareMeaning, flowText, inWords, MAX_ARROWS, MAX_BOXES, meaningSummary, type Meaning } from './meaning'

  let {
    meaning,
    path,
    lead,
    query = '',
    before,
    found = $bindable(),
  }: {
    meaning: Meaning
    path: string
    /** What the bar starts with: the switch between views and the search box. */
    lead?: Snippet
    query?: string
    /** The same in the version before: null when that wasn't such a file, undefined when there
     * was none, and then there's nothing to compare. */
    before?: Meaning | null
    /** How many boxes the search finds; undefined until it has looked. */
    found?: number
  } = $props()

  let showChanges = $state(true)
  let changes = $derived(before === undefined ? null : compareMeaning(before, meaning))
  let marked = $derived(showChanges ? changes : null)
  let shown = $derived(marked ? marked.meaning : meaning)
  let tooBig = $derived(shown.boxes.length > MAX_BOXES || shown.arrows.length > MAX_ARROWS)

  // The search redraws once typing pauses, not at every key.
  let searched = $state('')
  $effect(() => {
    const q = query
    const t = setTimeout(() => (searched = q), q ? 250 : 0)
    return () => clearTimeout(t)
  })
  let matches = $derived(boxesMatching(shown, searched))
  $effect(() => {
    found = searched === query ? matches.size : undefined
  })

  let noun = $derived(meaning.kind === 'jobs' ? 'jobs' : 'services')
  let changeText = $derived.by(() => {
    if (!changes) return ''
    const parts = ([[changes.changed.size, 'changed'], [changes.added.size, 'added'], [changes.removed.size, 'removed']] as [number, string][]).filter(([n]) => n)
    // An arrow comes or goes with its boxes, or with what the one that waits says: one of those is
    // counted already.
    return parts.length ? parts.map(([n, w]) => `${n.toLocaleString()} ${w}`).join(' · ') : `No changes to the ${noun}`
  })

  let root = $state<HTMLElement>()
  const looks = new LookAt(() => root)
  let view = $state<DrawingStage>()
  let src = $state('')
  let error = $state('')
  // The file last placed: painting boxes redraws without moving the view.
  let placedFor: Meaning | null = null
  let seq = 0
  $effect(() => {
    const [m, drawn, marks, hits, look] = [meaning, shown, marked, matches, looks.current]
    if (!look) return
    const mine = ++seq
    error = ''
    if (tooBig) {
      src = ''
      return
    }
    void (async () => {
      try {
        const svg = await drawMermaid(flowText(drawn, look.paint, marks, hits), { look, maxTextSize: MAX_TEXT, flowchart: { useMaxWidth: false, wrappingWidth: 420 } })
        if (mine !== seq) return
        view?.show(svg, placedFor !== m)
        placedFor = m
      } catch (e) {
        if (mine === seq) {
          src = ''
          error = mermaidProblem(e)
        }
      }
    })()
  })
</script>

<div class="meaning" bind:this={root}>
  {#if lead}<div class="top">{@render lead()}</div>{/if}

  <DrawingStage
    bind:this={view}
    bind:src
    label="{path} as {noun}, each with an arrow to what waits for it. Arrow keys scroll, plus and minus zoom, 0 fits."
    alt="{path} drawn as {noun}"
    problem={tooBig ? `Too big to draw: ${shown.boxes.length.toLocaleString()} ${noun} and ${shown.arrows.length.toLocaleString()} arrows, where a drawing holds ${MAX_BOXES} and ${MAX_ARROWS} at most. Tree shows all of it.` : error ? `Couldn't draw this file: ${error}. Tree shows all of it.` : ''}
  >
    {#snippet after(width)}
      {#if changes}
        <span class="sep" aria-hidden="true"></span>
        <button class="changes" aria-pressed={showChanges} onclick={() => (showChanges = !showChanges)} title="Show what this version changed: changed {noun} are outlined, added ones washed, removed ones struck through">
          <span class="swatch" aria-hidden="true"></span>Changes <span class={['counts', width < 640 && 'visually-hidden']}>{changeText}</span>
        </button>
      {/if}
      <span class="summary">{meaningSummary(meaning)}</span>
    {/snippet}
  </DrawingStage>

  <ul class="visually-hidden" aria-label="{path}: {noun}">
    {#each inWords(meaning) as line, i (i)}<li>{line}</li>{/each}
  </ul>
</div>

<style>
  .meaning {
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
</style>
