<script lang="ts">
  // The footer's word on how the repository on screen stores its data (#1296): git 2's sha1
  // objects and files refs, git 3's sha256 and reftable, or the parts of a mix. A click opens
  // the details.
  import { RepoFormats as ask } from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
  import { formatKind, formatLabel, formatTitle, idLength, type Formats } from './repoFormat'

  let { path }: { path: string } = $props()

  /** Each repository's formats, by path. A repository keeps its formats while it's open. */
  let known = $state<Record<string, Formats>>({})
  $effect(() => {
    const repo = path
    if (!repo || known[repo]) return
    void ask(repo)
      .then((f) => {
        known[repo] = f
      })
      .catch(() => {})
  })

  let formats = $derived(path ? known[path] : undefined)
  let kind = $derived(formats ? formatKind(formats) : undefined)

  let open = $state(false)
  let root = $state<HTMLElement>()
  let button = $state<HTMLButtonElement>()

  // Another tab's repository: the panel was about the last one.
  $effect(() => {
    void path
    open = false
  })

  // Escape is heard on the document: a click doesn't focus a button in WebKit, so the key
  // may not come from inside.
  $effect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      if (!root?.contains(e.target as Node)) open = false
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Only this panel closes, not the screen behind it.
      e.stopPropagation()
      open = false
      button?.focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', onKey, true)
    }
  })
</script>

{#if formats && kind}
  <span class="format" bind:this={root}>
    <button
      bind:this={button}
      class="meta {kind}"
      aria-expanded={open}
      aria-haspopup="dialog"
      aria-label="Repository format: {formatLabel(formats)}"
      title="How this repository stores its objects and refs"
      onclick={() => (open = !open)}
    >
      <span class="dot" aria-hidden="true"></span>repo {formatLabel(formats)}
    </button>
    {#if open}
      <div class="panel" role="dialog" aria-label="Repository format">
        <p class="title">{formatTitle(formats)}</p>
        <dl>
          <dt class="meta">objects</dt>
          <dd>{formats.objects}</dd>
          <dt class="meta">refs</dt>
          <dd>{formats.refs}</dd>
        </dl>
        {#if idLength(formats)}
          <p class="note">Commit ids are {idLength(formats)} characters.</p>
        {/if}
      </div>
    {/if}
  </span>
{/if}

<style>
  .format {
    position: relative;
    display: inline-flex;
    flex: none;
  }

  button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 20px;
    padding: 0 6px;
    border: none;
    border-radius: var(--r-sm);
    background: var(--wash-hover);
    color: var(--ink-soft);
    transition:
      background-color var(--dur-quick),
      color var(--dur-quick);
  }

  button:focus-visible {
    outline-offset: -2px;
  }

  .dot {
    width: 6px;
    height: 6px;
    box-sizing: border-box;
    border-radius: 50%;
    background: var(--ink-mute);
  }

  /* git 3 reads as different, not wrong: the teal voice, never a warning colour. */
  button.git3,
  button.mixed {
    background: color-mix(in srgb, var(--accent-a) 14%, transparent);
    color: var(--accent-a);
  }

  button.git3 .dot {
    background: var(--accent-a);
  }

  /* A mix is half way: the dot is a ring. */
  button.mixed .dot {
    background: none;
    border: 1.5px solid var(--accent-a);
  }

  button:hover,
  button[aria-expanded='true'] {
    background: color-mix(in srgb, var(--ink) 10%, transparent);
  }

  button.git3:hover,
  button.git3[aria-expanded='true'],
  button.mixed:hover,
  button.mixed[aria-expanded='true'] {
    background: color-mix(in srgb, var(--accent-a) 22%, transparent);
  }

  .panel {
    position: absolute;
    z-index: 20;
    bottom: calc(100% + 6px);
    left: 0;
    width: 300px;
    box-sizing: border-box;
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    background: var(--paper);
    border: 1px solid var(--paper-edge);
    border-radius: var(--r-md);
    box-shadow: var(--shadow);
    color: var(--ink);
    font-family: var(--font-ui);
    text-transform: none;
    letter-spacing: normal;
  }

  .title {
    margin: 0;
    font-weight: 500;
  }

  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    column-gap: 16px;
    row-gap: 2px;
    margin: 0;
  }

  dd {
    margin: 0;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-soft);
  }

  .git3 ~ .panel dd,
  .mixed ~ .panel dd {
    color: var(--accent-a);
  }

  .note {
    margin: 0;
    color: var(--ink-soft);
    font-size: calc(13px * var(--ui-scale));
  }
</style>
