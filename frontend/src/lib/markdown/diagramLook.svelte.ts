// Mermaid drawings in the app's own colours (#1393). A drawing is shown as an image, which
// can't see the page's CSS, so its colours are read from the tokens where it sits and written
// into Mermaid's base theme. Read there, they follow the UI theme, light or dark, and inside a
// file preview the code colours' ground. look.version moves whenever any of those may have
// changed, or the interface font has: a drawing that reads it is drawn again.

export type Rgb = [number, number, number]

/** The tokens a drawing is coloured from, by what they're used for. */
const TOKENS = {
  paper: '--paper',
  raised: '--paper-warm',
  deep: '--paper-deep',
  edge: '--paper-edge',
  ink: '--ink',
  mute: '--ink-mute',
  link: '--link',
  accentA: '--accent-a',
  accentB: '--accent-b',
  accentC: '--accent-c',
  warning: '--warning',
} as const
const LANES = 6

export type Tokens = Record<keyof typeof TOKENS, Rgb> & { lanes: Rgb[] }

/** A wash and its outline, for rows a drawing paints. */
export interface Wash {
  fill: string
  stroke: string
}

export interface Look {
  dark: boolean
  /** Mermaid's themeVariables, for theme: 'base'. */
  variables: Record<string, string | boolean | string[]>
  /** Rows changed, added and removed since the version before, and rows the search finds. */
  paint: { changed: { stroke: string }; added: Wash; removed: { mute: string }; match: Wash }
}

export const hex = (c: Rgb) => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`

/** w of a over b. */
export const mix = (a: Rgb, b: Rgb, w: number): Rgb => [a[0] * w + b[0] * (1 - w), a[1] * w + b[1] * (1 - w), a[2] * w + b[2] * (1 - w)]

/** WCAG relative luminance. */
export function luminance([r, g, b]: Rgb): number {
  const lin = (v: number) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** Whether a ground is dark: what Mermaid's darkMode asks. */
export const isDark = (ground: Rgb) => luminance(ground) < 0.2

/** Twelve, as Mermaid's palettes hold: the lanes over again. */
const twelve = <T>(list: T[]) => Array.from({ length: 12 }, (_, i) => list[i % list.length])

/** Mermaid's theme variables for a drawing on these tokens, in this font. */
export function lookFrom(t: Tokens, font: string): Look {
  const dark = isDark(t.paper)
  const line = hex(t.mute)
  // Outlines in the teal accent, as the app's own boxes are inked; edges in the muted ink.
  const border = hex(mix(t.accentA, t.raised, 0.7))
  const ink = hex(t.ink)
  const raised = hex(t.raised)
  const lanes = twelve(t.lanes)
  const variables: Look['variables'] = {
    darkMode: dark,
    fontFamily: font,
    background: hex(t.paper),
    // Boxes: raised from the ground, outlined, with the window's ink.
    mainBkg: raised,
    primaryColor: raised,
    primaryTextColor: ink,
    primaryBorderColor: border,
    nodeBorder: border,
    secondaryColor: hex(mix(t.accentA, t.raised, 0.18)),
    tertiaryColor: hex(mix(t.accentB, t.raised, 0.14)),
    textColor: ink,
    titleColor: ink,
    lineColor: line,
    edgeLabelBackground: hex(t.paper),
    clusterBkg: hex(t.deep),
    clusterBorder: hex(t.edge),
    noteBkgColor: hex(mix(t.warning, t.raised, 0.18)),
    noteBorderColor: hex(t.warning),
    noteTextColor: ink,
    // Sequence diagrams.
    actorBkg: raised,
    actorBorder: border,
    actorTextColor: ink,
    actorLineColor: line,
    signalColor: ink,
    signalTextColor: ink,
    labelBoxBkgColor: raised,
    labelBoxBorderColor: border,
    labelTextColor: ink,
    loopTextColor: ink,
    activationBkgColor: hex(t.deep),
    activationBorderColor: border,
    sequenceNumberColor: hex(t.paper),
    // Palettes (pie, timeline, mind map, git graph, the json diagram's depths): the lanes.
    borderColorArray: lanes.map(hex),
    // Faint, so a depth's header never reads as a painted (changed or found) row.
    bkgColorArray: lanes.map((c) => hex(mix(c, t.raised, 0.07))),
    pieStrokeColor: hex(t.paper),
    pieOuterStrokeColor: hex(t.edge),
    pieSectionTextColor: hex(t.paper),
    pieTitleTextColor: ink,
    pieLegendTextColor: ink,
    commitLabelColor: ink,
    commitLabelBackground: raised,
    // The json diagram: the tree's colours for keys and values.
    jsonBoxBkg: raised,
    jsonHeaderTextColor: ink,
    jsonKeyColor: hex(t.accentA),
    jsonStringColor: hex(t.accentC),
    jsonNumberColor: hex(t.accentB),
    jsonBooleanColor: hex(t.accentB),
    jsonNullColor: hex(t.accentB),
    jsonSummaryColor: hex(t.mute),
    jsonEdgeColor: line,
  }
  // A box's outline goes by its depth, in any lane but the first: that rose is for changes.
  twelve(t.lanes.slice(1)).forEach((c, i) => (variables[`jsonBorder${i}`] = hex(c)))
  lanes.forEach((c, i) => {
    variables[`pie${i + 1}`] = hex(c)
    variables[`cScale${i}`] = hex(mix(c, t.raised, 0.3))
    variables[`cScaleLabel${i}`] = ink
    if (i < 8) {
      variables[`git${i}`] = hex(c)
      variables[`gitBranchLabel${i}`] = hex(t.paper)
    }
  })
  return {
    dark,
    variables,
    paint: {
      changed: { stroke: hex(t.link) },
      added: { fill: hex(mix(t.link, t.raised, 0.16)), stroke: hex(t.link) },
      removed: { mute: hex(t.mute) },
      match: { fill: hex(mix(t.accentA, t.raised, 0.18)), stroke: hex(t.accentA) },
    },
  }
}

// Reading colours: a token's value as the engine resolves it, turned into numbers.

let canvas: CanvasRenderingContext2D | null = null

/** A resolved CSS colour as numbers: rgb() and color(srgb …) read directly, anything else
 * through a canvas, which knows every colour the engine does. */
export function rgbOf(css: string): Rgb {
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(css)
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])]
  const srgb = /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(css)
  if (srgb) return [Number(srgb[1]) * 255, Number(srgb[2]) * 255, Number(srgb[3]) * 255]
  canvas ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!canvas) return [0, 0, 0]
  canvas.clearRect(0, 0, 1, 1)
  canvas.fillStyle = '#000'
  canvas.fillStyle = css
  canvas.fillRect(0, 0, 1, 1)
  const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data
  return [r, g, b]
}

/** The tokens at el, each resolved by the engine as the colour of a probe inside it. */
export function tokensAt(el: Element): Tokens {
  const probe = document.createElement('span')
  probe.hidden = true
  el.appendChild(probe)
  const read = (name: string) => {
    probe.style.color = `var(${name})`
    return rgbOf(getComputedStyle(probe).color)
  }
  try {
    const tokens = Object.fromEntries(Object.entries(TOKENS).map(([k, name]) => [k, read(name)])) as Record<keyof typeof TOKENS, Rgb>
    return { ...tokens, lanes: Array.from({ length: LANES }, (_, i) => read(`--lane-${i}`)) }
  } finally {
    probe.remove()
  }
}

/** How a drawing at el should look. */
export const lookAt = (el: Element): Look => lookFrom(tokensAt(el), getComputedStyle(el).fontFamily)

/** Moves when the window's theme, light or dark, code colours or fonts may have changed. */
export const look = $state({ version: 0 })

if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  new MutationObserver(() => look.version++).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-ui-theme', 'data-code-ground', 'data-code-theme', 'style'],
  })
}

/**
 * The look of a drawing at an element, kept current: it changes only when the colours or font
 * do, so a drawing isn't made again for every other change to the root's style. Create it
 * while a component is set up.
 */
export class LookAt {
  current = $state.raw<Look | null>(null)
  #key = ''

  constructor(el: () => Element | undefined) {
    $effect(() => {
      void look.version
      const at = el()
      if (!at) return
      const next = lookAt(at)
      const key = JSON.stringify(next)
      if (key === this.#key) return
      this.#key = key
      this.current = next
    })
  }
}
