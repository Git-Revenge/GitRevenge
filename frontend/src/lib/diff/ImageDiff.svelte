<script lang="ts">
  import type { MenuItem } from '../ContextMenu.svelte'
  import Icon from '../ui/Icon.svelte'
  import Stepper from '../ui/Stepper.svelte'
  import type * as git from '../../../bindings/github.com/git-revenge/gitrevenge/internal/git/models.js'

  let { contents }: { contents: git.FileContents } = $props()

  // One component for comparing and for viewing a single version (the rendered file view).
  let both = $derived(contents.old.exists && contents.new.exists)
  let mode = $state<'side' | 'swipe' | 'file'>('side')
  /** "fit" shrinks each image to the room it has; a number is a zoom factor. */
  let zoom = $state<'fit' | number>('fit')
  let swipe = $state(50)
  /** Pixel size of each loaded image, by its data URL. */
  let dims = $state<Record<string, { w: number; h: number }>>({})
  /** How wide each image is drawn, by its data URL. */
  let widths = $state<Record<string, number>>({})

  // A file only on one side has nothing to compare: show that version.
  $effect(() => {
    if (!both && mode !== 'file') mode = 'file'
  })

  let shown = $derived(contents.new.exists ? contents.new : contents.old)

  function measured(e: Event) {
    const img = e.currentTarget as HTMLImageElement
    dims[img.src] = { w: img.naturalWidth, h: img.naturalHeight }
  }
  function drawnWidth(img: HTMLImageElement) {
    const watch = new ResizeObserver(() => (widths[img.src] = img.clientWidth))
    watch.observe(img)
    return () => watch.disconnect()
  }
  const pixels = (url: string) => (dims[url] ? ` · ${dims[url].w} × ${dims[url].h}` : '')
  /** The width an image is drawn at, once zoomed: until it has loaded, its own. */
  const zoomed = (url: string) => (zoom === 'fit' || !dims[url] ? undefined : `${dims[url].w * zoom}px`)

  const src = (s: git.Side) => `data:${contents.mime};base64,${s.image}`

  const ZOOMS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 8]
  const fitOf = (s: git.Side) => (dims[src(s)]?.w && widths[src(s)] ? widths[src(s)] / dims[src(s)].w : 0)
  /** How far the images are zoomed. Fitted, two of different sizes differ: the new one's counts. */
  let scale = $derived(zoom === 'fit' ? fitOf(shown) || 1 : zoom)
  let closer = $derived(ZOOMS.find((z) => z > scale + 0.005))
  let further = $derived(ZOOMS.findLast((z) => z < scale - 0.005))
  let uneven = $derived(zoom === 'fit' && mode === 'side' && both && Math.round(fitOf(contents.old) * 100) !== Math.round(fitOf(contents.new) * 100))
  let percent = $derived(Math.round(scale * 100))
  const zoomItems = (): MenuItem[] => [
    { label: 'Fit', hint: 'No wider than the view', checked: zoom === 'fit', run: () => void (zoom = 'fit') },
    ...ZOOMS.map((z) => ({ label: `${z * 100}%`, hint: z === 1 ? 'Actual size' : undefined, checked: zoom === z, run: () => void (zoom = z) })),
  ]
  const size = (n: number) => (n < 1024 ? `${n} B` : n < 1 << 20 ? `${(n / 1024).toFixed(1)} KB` : `${(n / (1 << 20)).toFixed(1)} MB`)
</script>

<div class={['images', zoom !== 'fit' && 'zoomed']}>
  <div class="modes">
    <span class="segmented" role="group" aria-label="Image view">
      {#if both}
        <button aria-pressed={mode === 'side'} onclick={() => (mode = 'side')}>Side by side</button>
        <button aria-pressed={mode === 'swipe'} onclick={() => (mode = 'swipe')}>Swipe</button>
      {/if}
      <button aria-pressed={mode === 'file'} onclick={() => (mode = 'file')}>This version</button>
    </span>
    <Stepper
      label="Zoom"
      value={uneven ? 'Fit' : `${percent}%`}
      valueName="Zoom: {uneven ? 'each fitted' : `${percent} percent`}. Choose a zoom"
      less={{ label: 'Zoom out', off: further ? false : 'Zoomed out as far as it goes', run: () => further && (zoom = further) }}
      more={{ label: 'Zoom in', off: closer ? false : 'Zoomed in as far as it goes', run: () => closer && (zoom = closer) }}
      items={zoomItems}
    >
      <button class="step" aria-label="Fit to the view" aria-pressed={zoom === 'fit'} title="Fit" onclick={() => (zoom = 'fit')}><Icon name="fit" size={16} /></button>
    </Stepper>
    {#if mode === 'swipe'}<input type="range" min="0" max="100" bind:value={swipe} aria-label="Swipe position" />{/if}
  </div>

  {#if mode === 'file'}
    <figure class="single">
      <figcaption class="meta">
        {contents.new.exists ? 'This version' : 'Deleted · last version'} · {size(shown.size)}{pixels(src(shown))}
      </figcaption>
      <img src={src(shown)} alt={contents.path} onload={measured} {@attach drawnWidth} style:width={zoomed(src(shown))} />
    </figure>
  {:else if mode === 'swipe' && both}
    <div class="swipe">
      <img src={src(contents.new)} alt="New version" onload={measured} {@attach drawnWidth} style:width={zoomed(src(contents.new))} />
      <img class="over" src={src(contents.old)} alt="Old version" onload={measured} style:width={zoomed(src(contents.old))} style:clip-path="inset(0 {100 - swipe}% 0 0)" />
    </div>
  {:else}
    <div class="side">
      {#each [['Before', contents.old], ['After', contents.new]] as [label, s] (label)}
        {const side = $derived(s as git.Side)}
        <figure>
          <figcaption class="meta">{label}{side.exists ? ` · ${size(side.size)}` : ''}{side.exists ? pixels(src(side)) : ''}</figcaption>
          {#if side.exists}<img src={src(side)} alt="{label} version" onload={measured} {@attach drawnWidth} style:width={zoomed(src(side))} />{:else}<p class="muted">Not present</p>{/if}
        </figure>
      {/each}
    </div>
  {/if}
</div>

<style>
  .images {
    padding: 16px;
  }

  .modes {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 12px;
    align-items: center;
    margin-bottom: 12px;
  }

  input[type='range'] {
    accent-color: var(--accent);
  }

  .side {
    display: flex;
    gap: 16px;
  }

  figure {
    flex: 1;
    margin: 0;
    min-width: 0;
  }

  figcaption {
    color: var(--ink-mute);
    margin-bottom: 6px;
  }

  img {
    max-width: 100%;
    /* A checkerboard shows transparency. */
    background: repeating-conic-gradient(var(--paper-deep) 0% 25%, var(--paper-warm) 0% 50%) 50% / 16px 16px;
  }

  .swipe {
    position: relative;
    display: inline-block;
  }

  .swipe .over {
    position: absolute;
    inset: 0;
  }

  .muted {
    color: var(--ink-mute);
  }

  .single {
    margin: 0;
  }

  .single img {
    max-width: 100%;
    height: auto;
  }

  /* Zoomed: the view scrolls when they're larger than it, and two stay beside each other. */
  .zoomed img {
    max-width: none;
  }

  .zoomed figure {
    flex-shrink: 0;
  }

  .zoomed .side figure {
    flex-basis: auto;
  }
</style>
