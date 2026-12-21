import { readFileSync, writeFileSync } from 'node:fs'
const f = process.argv[2]
let s = readFileSync(f, 'utf8')
const rep = (a, b) => { if (!s.includes(a)) throw new Error('missing: ' + a.slice(0, 60)); s = s.replace(a, b) }
rep(`  import { drawMermaid, svgAddress } from '../../markdown/mermaidDraw'`, `  import type { Snippet } from 'svelte'
  import { drawMermaid, svgAddress } from '../../markdown/mermaidDraw'`)
rep(`  let { value, path }: { value: unknown; path: string } = $props()`, `  /** lead: what the bar starts with, such as the Tree | Diagram switch. */
  let { value, path, lead }: { value: unknown; path: string; lead?: Snippet } = $props()`)
rep(`  <div class="bar">
    <span class="levels"`, `  <div class="bar">
    {@render lead?.()}
    <span class="levels"`)
writeFileSync(f, s)
