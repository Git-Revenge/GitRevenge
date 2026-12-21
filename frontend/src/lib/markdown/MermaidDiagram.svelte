<script lang="ts">
  // A Mermaid diagram, drawn by mermaid and shown through <img>. mermaidDraw.ts says why an
  // image, and what Mermaid is told.
  import { LookAt } from './diagramLook.svelte'
  import { drawMermaid, svgAddress } from './mermaidDraw'
  import { mermaidProblem } from './mermaidError'

  let { code }: { code: string } = $props()

  let figure = $state<HTMLElement>()
  // The app's colours where the diagram sits; a new theme draws it again.
  const looks = new LookAt(() => figure)

  let src = $state('')
  let error = $state('')

  let seq = 0
  $effect(() => {
    const text = code
    const look = looks.current
    if (!look) return
    const mine = ++seq
    src = ''
    error = ''
    void (async () => {
      try {
        const svg = await drawMermaid(text, { look })
        if (mine === seq) src = svgAddress(svg)
      } catch (e) {
        if (mine === seq) error = mermaidProblem(e)
      }
    })()
  })
</script>

<figure class="mermaid" bind:this={figure}>
  {#if src}
    <img {src} alt="Mermaid diagram" />
  {:else if error}
    <p class="error" role="alert">Couldn't draw this diagram: {error}</p>
    <pre><code>{code}</code></pre>
  {:else}
    <p class="muted">Drawing…</p>
  {/if}
</figure>

<style>
  .mermaid {
    margin: 12px 0;
    overflow-x: auto;
  }

  img {
    max-width: 100%;
    height: auto;
  }

  .error {
    color: var(--danger);
    font-size: calc(13px * var(--ui-scale));
  }

  pre {
    padding: 10px 12px;
    background: var(--paper-warm);
    border-radius: var(--r-sm);
    font-family: var(--font-mono);
    font-size: calc(13px * var(--ui-scale));
    overflow-x: auto;
  }

  .muted {
    color: var(--ink-mute);
    font-style: italic;
  }
</style>
