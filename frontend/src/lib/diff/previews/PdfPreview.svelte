<script lang="ts">
  // A PDF drawn page by page with pdf.js, onto a canvas. pdf.js never runs a document's
  // JavaScript when rendering pages (and since v6 never uses eval); XFA forms are off, and no
  // annotation layer is drawn, so links and form fields in the PDF are inert. pdf.js loads on
  // first use.
  import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
  import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
  import Icon from '../../ui/Icon.svelte'
  import { roving } from '../../ui/roving'
  import Stepper from '../../ui/Stepper.svelte'
  import type { MenuItem } from '../../ContextMenu.svelte'
  import type { PreviewProps } from './registry'

  let { loadData }: PreviewProps = $props()

  let doc = $state<PDFDocumentProxy | null>(null)
  let error = $state('')
  let page = $state(1)
  /** "fit" scales to the view's width; a number is a zoom factor. */
  let zoom = $state<'fit' | number>('fit')
  let canvas = $state<HTMLCanvasElement>()
  let width = $state(800)
  /** The width of the page shown, at 100%. */
  let pageWidth = $state(0)
  let fitScale = $derived(pageWidth ? Math.max(0.25, (width - 32) / pageWidth) : 1)
  let scale = $derived(zoom === 'fit' ? fitScale : zoom)

  $effect(() => {
    let cancelled = false
    let loading: PDFDocumentLoadingTask | undefined
    doc = null
    error = ''
    page = 1
    void (async () => {
      try {
        const b64 = loadData ? await loadData() : ''
        if (!b64) throw new Error('The file is empty or missing.')
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
        const pdfjs = await import('pdfjs-dist')
        pdfjs.GlobalWorkerOptions.workerSrc = workerSrc
        loading = pdfjs.getDocument({ data: bytes, enableXfa: false })
        const loaded = await loading.promise
        if (!cancelled) doc = loaded
      } catch (e) {
        if (!cancelled) error = e instanceof Error ? e.message : String(e)
      }
    })()
    return () => {
      cancelled = true
      void loading?.destroy()
    }
  })

  // Draw the current page whenever the page, zoom or width changes.
  $effect(() => {
    const d = doc
    const n = page
    const z = zoom
    const w = width
    const c = canvas
    if (!d || !c) return
    let task: RenderTask | undefined
    let stale = false
    void d.getPage(n).then((p) => {
      if (stale) return
      const base = p.getViewport({ scale: 1 })
      pageWidth = base.width
      const scale = z === 'fit' ? Math.max(0.25, (w - 32) / base.width) : z
      const viewport = p.getViewport({ scale })
      const dpr = window.devicePixelRatio || 1
      c.width = Math.floor(viewport.width * dpr)
      c.height = Math.floor(viewport.height * dpr)
      c.style.width = `${Math.floor(viewport.width)}px`
      c.style.height = `${Math.floor(viewport.height)}px`
      task = p.render({ canvas: c, viewport, transform: dpr === 1 ? undefined : [dpr, 0, 0, dpr, 0, 0] })
      task.promise.catch(() => {}) // cancelled by a newer render
    })
    return () => {
      stale = true
      task?.cancel()
    }
  })

  const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4]
  let closer = $derived(ZOOMS.find((z) => z > scale + 0.01))
  let further = $derived(ZOOMS.findLast((z) => z < scale - 0.01))
  let percent = $derived(Math.round(scale * 100))
  const zoomItems = (): MenuItem[] => [
    { label: 'Fit width', hint: `${Math.round(fitScale * 100)}%`, checked: zoom === 'fit', run: () => void (zoom = 'fit') },
    ...ZOOMS.map((z) => ({ label: `${z * 100}%`, hint: z === 1 ? 'Actual size' : undefined, checked: zoom === z, run: () => void (zoom = z) })),
  ]

  /** Takes a page number as it's typed, once it names a page. */
  function typed(e: Event) {
    const n = (e.currentTarget as HTMLInputElement).valueAsNumber
    if (doc && Number.isInteger(n) && n >= 1 && n <= doc.numPages) page = n
  }
</script>

<div class="pdf" bind:clientWidth={width}>
  {#if error}
    <p class="error" role="alert">Couldn't open this PDF: {error}</p>
  {:else if !doc}
    <p class="muted">Opening…</p>
  {:else}
    <div class="bar" role="toolbar" aria-label="PDF pages and zoom" {@attach roving}>
      <Stepper
        label="Page"
        less={{ label: 'Previous page', icon: 'back', off: page <= 1 ? 'This is the first page' : false, run: () => page-- }}
        more={{ label: 'Next page', icon: 'right', off: page >= doc.numPages ? 'This is the last page' : false, run: () => page++ }}
      >
        {#snippet field()}
          <input type="number" min="1" max={doc!.numPages} value={page} oninput={typed} onchange={(e) => (e.currentTarget.value = String(page))} aria-label="Page number" />
          <span class="of">of {doc!.numPages.toLocaleString()}</span>
        {/snippet}
      </Stepper>
      <Stepper
        label="Zoom"
        value="{percent}%"
        valueName="Zoom: {percent} percent. Choose a zoom"
        less={{ label: 'Zoom out', off: further ? false : 'Zoomed out as far as it goes', run: () => further && (zoom = further) }}
        more={{ label: 'Zoom in', off: closer ? false : 'Zoomed in as far as it goes', run: () => closer && (zoom = closer) }}
        items={zoomItems}
      >
        <button class="step" aria-label="Fit the page to the width" aria-pressed={zoom === 'fit'} title="Fit width" onclick={() => (zoom = 'fit')}><Icon name="fit" size={16} /></button>
      </Stepper>
    </div>
    <div class="page"><canvas bind:this={canvas} aria-label="Page {page} of {doc.numPages}"></canvas></div>
  {/if}
</div>

<style>
  .pdf {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    padding: 12px 16px 24px;
  }

  .bar {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
    padding: 4px 0 8px;
    background: var(--paper);
  }

  .bar input {
    width: 60px;
    height: var(--btn-h-sm);
    padding: 0 4px 0 8px;
    box-sizing: border-box;
    font-family: var(--font-mono);
    font-size: calc(12.5px * var(--ui-scale));
  }

  .of {
    padding: 0 6px 0 4px;
    font-family: var(--font-mono);
    font-size: calc(12.5px * var(--ui-scale));
    color: var(--ink-soft);
    white-space: nowrap;
  }

  .page {
    overflow: auto;
  }

  canvas {
    display: block;
    margin: 0 auto;
    background: #fff;
    box-shadow: var(--shadow);
  }

  .error {
    color: var(--danger);
  }

  .muted {
    color: var(--ink-mute);
    font-style: italic;
  }
</style>
