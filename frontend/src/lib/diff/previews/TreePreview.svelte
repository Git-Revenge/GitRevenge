<script lang="ts">
  // A JSON, YAML or TOML file as a collapsible tree with search, or as a diagram of boxes
  // (DataDiagram). A workflow or a Compose file can also be shown as its jobs or services and
  // what waits for what (MeaningDiagram, #1386). A file that doesn't parse shows the parse error; Raw shows its text. A
  // container row's menu draws the diagram from that row down, or copies its path.
  import { SvelteSet } from 'svelte/reactivity'
  import ContextMenu, { type MenuItem } from '../../ContextMenu.svelte'
  import { copyText } from '../../native'
  import { toasts } from '../../toasts.svelte'
  import Icon from '../../ui/Icon.svelte'
  import { roving } from '../../ui/roving'
  import DataDiagram from './DataDiagram.svelte'
  import { valueBefore } from './changes'
  import { matching } from './diagram'
  import MeaningDiagram from './MeaningDiagram.svelte'
  import { meaningOf } from './meaning'
  import type { PreviewProps } from './registry'
  import { flatten, parseStructured, stepsLabel, stepsTo, valueAt, visibleNodes, type Node, type Step } from './structured'

  const MAX_LINES = 5000
  // Tree or Diagram, remembered once for every data file, as Rendered is.
  const VIEW_KEY = 'gitrevenge.dataView'
  // Whether the files that have jobs or services show them, remembered apart from the choice
  // above, which the other data files keep.
  const MEANING_KEY = 'gitrevenge.meaningView'

  let { path, text, oldText }: PreviewProps = $props()

  let parsed = $derived(parseStructured(path, text))
  // The version before, for the diagram to paint what changed; none if it didn't parse.
  let before = $derived.by(() => {
    if (oldText === undefined) return undefined
    const old = parseStructured(path, oldText)
    return old.ok ? old.value : undefined
  })
  let nodes = $derived(parsed.ok ? flatten(parsed.value) : [])
  let query = $state('')
  let meaning = $derived(parsed.ok ? meaningOf(path, parsed.value) : null)
  let meaningBefore = $derived(before === undefined ? undefined : meaningOf(path, before))
  type View = 'tree' | 'diagram' | 'meaning'
  let data = $state<'tree' | 'diagram'>(readShownAs())
  let meant = $state(readMeant())
  let shownAs = $derived<View>(meaning && meant ? 'meaning' : data)
  function readMeant(): boolean {
    try {
      return localStorage.getItem(MEANING_KEY) === 'on'
    } catch {
      return false
    }
  }
  function readShownAs(): 'tree' | 'diagram' {
    try {
      return localStorage.getItem(VIEW_KEY) === 'diagram' ? 'diagram' : 'tree'
    } catch {
      return 'tree'
    }
  }
  function showAs(as: View) {
    const had = !!meaning
    if (had) meant = as === 'meaning'
    if (as !== 'meaning') data = as
    try {
      if (had) localStorage.setItem(MEANING_KEY, as === 'meaning' ? 'on' : 'off')
      if (as !== 'meaning') localStorage.setItem(VIEW_KEY, as)
    } catch {
      // Storage unavailable; the choice lasts for this session only.
    }
  }
  const collapsed = new SvelteSet<string>()

  // Drawn from a row down: the steps to it, for this file. Kept while the file shows another
  // version, as long as the steps still lead somewhere in it.
  let from = $state.raw<{ file: string; steps: Step[] } | null>(null)
  let part = $derived.by(() => {
    if (!parsed.ok || !from || from.file !== path) return null
    const at = valueAt(parsed.value, from.steps)
    return at.found ? { steps: from.steps, value: at.value } : null
  })
  // The same part in the version before. Missing there, all of it is new: an empty box of its
  // kind stands in, so every row counts as added.
  let partBefore = $derived.by(() => {
    if (!part || !parsed.ok || before === undefined) return before
    const at = valueBefore(before, parsed.value, part.steps)
    return at.found ? at.value : Array.isArray(part.value) ? [] : {}
  })

  let menu = $state<{ x: number; y: number; items: MenuItem[] } | null>(null)
  function menuFor(n: Node, x: number, y: number) {
    const items: MenuItem[] = []
    if (n.depth > 0) {
      items.push({
        label: 'Show as a diagram from here',
        icon: 'map',
        run: () => {
          from = { file: path, steps: stepsTo(nodes, n.id) }
          showAs('diagram')
        },
      })
    }
    items.push({
      label: 'Copy path',
      icon: 'copy',
      run: () => {
        void copyText(n.id)
        toasts.show(`Copied ${n.id}.`)
      },
    })
    menu = { x, y, items }
  }
  function onRowMenu(e: MouseEvent, n: Node) {
    e.preventDefault()
    menuFor(n, e.clientX, e.clientY)
  }
  function onRowKey(e: KeyboardEvent, n: Node) {
    if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return
    e.preventDefault()
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    menuFor(n, box.left + 32, box.bottom)
  }

  let shown = $derived(visibleNodes(nodes, collapsed, query))
  // How many rows the search finds, shown in the field. The diagram counts its own, since it
  // may draw rows this version took out; undefined while it's still looking.
  let inDiagram = $state<number>()
  let found = $derived.by(() => {
    const q = query.trim()
    if (!q || !parsed.ok) return ''
    const n = shownAs !== 'tree' ? inDiagram : matching(parsed.value, q).length
    if (n === undefined) return ''
    return n === 0 ? 'No matches' : n === 1 ? '1 match' : `${n.toLocaleString()} matches`
  })

  function toggle(id: string) {
    if (collapsed.has(id)) collapsed.delete(id)
    else collapsed.add(id)
  }

  function collapseAll() {
    for (const n of nodes) if (n.container && n.depth > 0) collapsed.add(n.id)
  }
</script>

{#snippet lead()}
  <span class="segmented" role="group" aria-label="Show as">
    <button aria-pressed={shownAs === 'tree'} onclick={() => showAs('tree')}>Tree</button>
    <button aria-pressed={shownAs === 'diagram'} onclick={() => showAs('diagram')}>Diagram</button>
    {#if meaning}<button aria-pressed={shownAs === 'meaning'} onclick={() => showAs('meaning')}>{meaning.kind === 'jobs' ? 'Jobs' : 'Services'}</button>{/if}
  </span>
  <label class="search">
    <Icon name="search" size={14} />
    <input type="search" placeholder="Search keys and values" aria-label="Search keys and values" bind:value={query} />
    <span class="found" class:shown={!!found} aria-live="polite">{found}</span>
  </label>
{/snippet}

<div class="tree">
  {#if !parsed.ok}
    <p class="error" role="alert"><Icon name="warning" /> Couldn't parse this file: {parsed.error}. Raw shows its text.</p>
  {:else if shownAs === 'meaning' && meaning}
    <MeaningDiagram {meaning} {path} {lead} {query} before={meaningBefore} bind:found={inDiagram} />
  {:else if shownAs === 'diagram'}
    {#if part}
      <div class="from">
        <span class="steps" title={stepsLabel(part.steps)}>From <b>{stepsLabel(part.steps)}</b></span>
        <button class="btn sm quiet" onclick={() => (from = null)}>Whole file</button>
      </div>
      <DataDiagram value={part.value} path="{path} › {stepsLabel(part.steps)}" {lead} {query} before={partBefore} bind:found={inDiagram} />
    {:else}
      <DataDiagram value={parsed.value} {path} {lead} {query} {before} bind:found={inDiagram} />
    {/if}
  {:else}
    <div class="top">{@render lead()}</div>
    <div class="stage-frame">
      <div class="stage-head" role="toolbar" aria-label="Tree" {@attach roving}>
        <button class="btn sm quiet" onclick={() => collapsed.clear()}>Expand all</button>
        <button class="btn sm quiet" onclick={collapseAll}>Collapse all</button>
        <span class="summary">{shown.length.toLocaleString()} of {nodes.length.toLocaleString()} lines</span>
      </div>
      <ul role="tree" aria-label={path}>
        {#each shown.slice(0, MAX_LINES) as n (n.id)}
          <li
            role="treeitem"
            aria-selected="false"
            aria-level={n.depth + 1}
            aria-expanded={n.container ? !collapsed.has(n.id) || !!query : undefined}
            style:padding-left="{n.depth * 16}px"
            oncontextmenu={n.container ? (e) => onRowMenu(e, n) : undefined}
            onkeydown={n.container ? (e) => onRowKey(e, n) : undefined}
          >
            {#if n.container}
              <button class="twisty" onclick={() => toggle(n.id)} aria-label="{collapsed.has(n.id) ? 'Expand' : 'Collapse'} {n.key || 'root'}"
                ><Icon name={collapsed.has(n.id) && !query ? 'right' : 'chevron'} size={12} /></button
              >
            {:else}<span class="leaf" aria-hidden="true"></span>{/if}
            {#if n.key}<span class="key">{n.key}</span><span class="colon">:</span>{/if}
            <span class="value {n.kind}">{n.summary}</span>
          </li>
        {/each}
      </ul>
    </div>
    {#if shown.length > MAX_LINES}<p class="meta">First {MAX_LINES.toLocaleString()} lines shown; search to narrow it down.</p>{/if}
  {/if}
</div>

{#if menu}
  <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => (menu = null)} />
{/if}

<style>
  .tree {
    padding: 12px 16px 24px;
    font-size: calc(13px * var(--ui-scale));
  }

  .top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    margin-bottom: 10px;
  }

  .search {
    display: inline-flex;
    flex: 0 1 400px;
    align-items: center;
    gap: 6px;
    min-width: 200px;
    height: var(--btn-h-md);
    box-sizing: border-box;
    padding: 0 4px 0 8px;
    border: 1px solid var(--paper-edge);
    border-radius: var(--r-sm);
    background: var(--paper);
    color: var(--ink-mute);
  }

  .search input {
    flex: 1;
    min-width: 0;
    border: none;
    background: none;
    padding: 5px 0;
  }

  /* What the search finds, inside the field, as a browser's find bar has it. */
  .found:not(.shown) {
    display: none;
  }

  .found {
    flex: none;
    padding: 2px 8px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--accent-a) 14%, transparent);
    color: var(--ink);
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
  }

  .from {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 8px;
    color: var(--ink-soft);
    font-size: calc(12px * var(--ui-scale));
  }

  .steps {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .steps b {
    font-family: var(--font-mono);
    font-weight: 500;
    color: var(--ink);
  }

  ul {
    list-style: none;
    margin: 0;
    padding: 8px 12px;
    font-family: var(--font-mono);
    font-size: calc(13px * var(--ui-scale));
    line-height: 1.7;
  }

  li {
    display: flex;
    align-items: baseline;
    gap: 4px;
    white-space: nowrap;
  }

  .twisty {
    display: inline-flex;
    align-self: center;
    padding: 1px;
    background: none;
    border: none;
    color: var(--ink-mute);
  }

  .leaf {
    display: inline-block;
    width: 14px;
  }

  .key {
    color: var(--accent-a);
  }

  .colon {
    color: var(--ink-faint);
  }

  .value {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .string {
    color: var(--accent-c);
  }

  .number,
  .boolean,
  .null {
    color: var(--accent-b);
  }

  .object,
  .array {
    color: var(--ink-mute);
  }

  .error {
    display: flex;
    gap: 8px;
    align-items: center;
    color: var(--danger);
  }
</style>
