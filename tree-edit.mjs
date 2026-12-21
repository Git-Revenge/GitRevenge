import { readFileSync, writeFileSync } from 'node:fs'
const f = process.argv[2]
let s = readFileSync(f, 'utf8')
const rep = (a, b) => { if (!s.includes(a)) throw new Error('missing: ' + a.slice(0, 60)); s = s.replace(a, b) }
rep(`  // A JSON, YAML or TOML file as a collapsible tree with search. A file that doesn't parse
  // shows the parse error; Raw shows its text.
  import { SvelteSet } from 'svelte/reactivity'
  import Icon from '../../ui/Icon.svelte'
  import type { PreviewProps } from './registry'`, `  // A JSON, YAML or TOML file as a collapsible tree with search, or as a diagram of boxes
  // (DataDiagram). A file that doesn't parse shows the parse error; Raw shows its text.
  import { SvelteSet } from 'svelte/reactivity'
  import Icon from '../../ui/Icon.svelte'
  import DataDiagram from './DataDiagram.svelte'
  import type { PreviewProps } from './registry'`)
rep(`  const MAX_LINES = 5000
`, `  const MAX_LINES = 5000
  // Tree or Diagram, remembered once for every data file, as Rendered is.
  const VIEW_KEY = 'gitrevenge.dataView'
`)
rep(`  let query = $state('')
`, `  let query = $state('')
  let shownAs = $state<'tree' | 'diagram'>(readShownAs())
  function readShownAs(): 'tree' | 'diagram' {
    try {
      return localStorage.getItem(VIEW_KEY) === 'diagram' ? 'diagram' : 'tree'
    } catch {
      return 'tree'
    }
  }
  function showAs(as: 'tree' | 'diagram') {
    shownAs = as
    try {
      localStorage.setItem(VIEW_KEY, as)
    } catch {
      // Storage unavailable; the choice lasts for this session only.
    }
  }
`)
rep(`  {:else}
    <div class="bar">
      <label class="search">`, `  {:else if shownAs === 'diagram'}
    <DataDiagram value={parsed.value} {path} lead={switcher} />
  {:else}
    <div class="bar">
      {@render switcher()}
      <label class="search">`)
rep(`<div class="tree">`, `{#snippet switcher()}
  <span class="segmented" role="group" aria-label="Show as">
    <button aria-pressed={shownAs === 'tree'} onclick={() => showAs('tree')}>Tree</button>
    <button aria-pressed={shownAs === 'diagram'} onclick={() => showAs('diagram')}>Diagram</button>
  </span>
{/snippet}

<div class="tree">`)
writeFileSync(f, s)
