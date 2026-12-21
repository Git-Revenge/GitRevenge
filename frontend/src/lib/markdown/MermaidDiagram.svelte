<script lang="ts">
  // A Mermaid diagram, drawn by mermaid and shown through <img>: an image never runs scripts,
  // handles events or follows links, whatever the SVG holds. Mermaid loads on first use.
  //
  // Mermaid builds no HTML from a diagram: every label is SVG text, written escaped, and markup
  // it doesn't know is shown as the text it is. At its 'stricter' level it also writes no link
  // to another site into the drawing, where 'strict' would. A link in an image can't be
  // followed anyway, so nothing is lost, and no outside address ends up in the picture.
  //
  // The drawing's colours are written out plainly (cssVariables: false). Left to itself Mermaid
  // writes them as CSS variables, color-mix() and relative colours, which the older web views
  // the app still runs in (macOS 13's) don't all have.
  import { theme } from '../theme.svelte'
  import { mermaidProblem } from './mermaidError'

  let { code }: { code: string } = $props()

  let src = $state('')
  let error = $state('')

  let seq = 0
  $effect(() => {
    const text = code
    const dark = theme.resolved === 'dark'
    const mine = ++seq
    src = ''
    error = ''
    void (async () => {
      try {
        const { default: mermaid } = await import('mermaid')
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'stricter',
          theme: dark ? 'dark' : 'neutral',
          output: { cssVariables: false },
          fontFamily: 'Fraunces Variable, Georgia, serif',
        })
        const { svg } = await mermaid.render(`mermaid-${crypto.randomUUID()}`, text)
        if (mine === seq) src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
      } catch (e) {
        if (mine === seq) error = mermaidProblem(e)
      }
    })()
  })
</script>

<figure class="mermaid">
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
