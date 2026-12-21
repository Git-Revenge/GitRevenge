// Every Mermaid drawing the app makes goes through here, with the same settings, and is shown
// through <img>: an image never runs scripts, handles events or follows links, whatever the
// SVG holds. Mermaid loads on first use.
//
// Mermaid builds no HTML from a diagram: every label is SVG text, written escaped, and markup
// it doesn't know is shown as the text it is. At its 'stricter' level it also writes no link
// to another site into the drawing, where 'strict' would. A link in an image can't be
// followed anyway, so nothing is lost, and no outside address ends up in the picture.
//
// The drawing's colours are written out plainly (cssVariables: false). Left to itself Mermaid
// writes them as CSS variables, color-mix() and relative colours, which the older web views
// the app still runs in (macOS 13's) don't all have.
import type { MermaidConfig } from 'mermaid'

export interface DrawOptions {
  dark: boolean
  /** The longest text Mermaid will draw; its own default is 50,000 characters. */
  maxTextSize?: number
  /** Settings for the json diagram. */
  json?: MermaidConfig['json']
}

// Mermaid's settings are global, and initialize() replaces them all. Drawing one diagram at a
// time keeps one drawing's settings from changing under another's.
let queue: Promise<unknown> = Promise.resolve()

/** Draws Mermaid text as SVG source. Throws Mermaid's error if it can't. */
export function drawMermaid(code: string, { dark, maxTextSize, json }: DrawOptions): Promise<string> {
  const run = queue.then(async () => {
    const { default: mermaid } = await import('mermaid')
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'stricter',
      theme: dark ? 'dark' : 'neutral',
      output: { cssVariables: false },
      fontFamily: 'Fraunces Variable, Georgia, serif',
      ...(maxTextSize ? { maxTextSize } : {}),
      ...(json ? { json } : {}),
    })
    const { svg } = await mermaid.render(`mermaid-${crypto.randomUUID()}`, code)
    return svg
  })
  queue = run.catch(() => undefined)
  return run
}

/** SVG source as an address an <img> can show. */
export function svgAddress(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
