// A JSON, YAML or TOML file drawn by Mermaid's json diagram: nested boxes of keys and values,
// each object or list in a box of its own, joined to its row in the box above.
//
// Every format goes in as JSON, from the same parse the tree uses. So the two views never
// disagree about a file, TOML draws, and YAML's tags, ? keys and several documents draw too,
// where Mermaid's own yaml diagram refuses them. Drawn either way, the picture is the same.

/** A file with more boxes than this opens folded, to the deepest level that keeps to it. */
export const OPEN_BOXES = 40
/** The most rows one drawing holds. Around 4,000 takes Mermaid about a second, and a picture
 * with more is too tall to read anyway: drawing less of the file is the way to see it. */
export const MAX_ROWS = 4000
/** The longest diagram text Mermaid is given. Its own default is 50,000 characters, which a
 * lock file passes long before MAX_ROWS. */
export const MAX_TEXT = 2_000_000

/** The smallest a drawing opens at. Fitting a big one in the stage would shrink its text past
 * reading; at this size the boxes' 14px text is about 8px, still legible. */
export const MIN_OPEN_SCALE = 0.6
/** How far the reader can zoom out and in. */
export const MIN_ZOOM = 0.02
export const MAX_ZOOM = 4

/** The scale a drawing opens at, given the scale that fits it in the stage: that one, unless
 * it's too small to read. */
export const openingScale = (fit: number) => (fit >= MIN_OPEN_SCALE ? fit : Math.min(1, MIN_OPEN_SCALE))

/** How a value's boxes and rows fall by depth. The top box is depth 0. */
export interface Shape {
  /** boxes[d]: the objects and lists at depth d that hold anything. */
  boxes: number[]
  /** rows[d]: the rows in those boxes, one per key or item. */
  rows: number[]
}

const isBox = (v: unknown): v is Record<string, unknown> | unknown[] =>
  v !== null && typeof v === 'object' && !(v instanceof Date) && Object.keys(v).length > 0

export function shapeOf(value: unknown): Shape {
  const boxes: number[] = []
  const rows: number[] = []
  const walk = (v: unknown, depth: number) => {
    if (!isBox(v)) return
    const children = Object.values(v)
    boxes[depth] = (boxes[depth] ?? 0) + 1
    rows[depth] = (rows[depth] ?? 0) + children.length
    for (const c of children) walk(c, depth + 1)
  }
  walk(value, 0)
  return { boxes, rows }
}

/** The deepest level there is: every box is drawn at this level or any above it. */
export const deepest = (shape: Shape) => Math.max(0, shape.boxes.length - 1)

/** The rows drawn when boxes deeper than level are folded; null draws them all. */
export function rowsAt(shape: Shape, level: number | null): number {
  const last = level === null ? shape.rows.length - 1 : level
  return shape.rows.slice(0, last + 1).reduce((a, b) => a + b, 0)
}

/** The boxes drawn when boxes deeper than level are folded; null draws them all. */
export function boxesAt(shape: Shape, level: number | null): number {
  const last = level === null ? shape.boxes.length - 1 : level
  return shape.boxes.slice(0, last + 1).reduce((a, b) => a + b, 0)
}

/** Whether level can be drawn at all. */
export const drawable = (shape: Shape, level: number | null) => rowsAt(shape, level) <= MAX_ROWS

/**
 * The level a file opens at: null (everything) when it has OPEN_BOXES boxes or fewer, else
 * the deepest level that keeps to them, and never one with more than MAX_ROWS rows. -1 when
 * even the top box alone has too many rows to draw.
 */
export function openingLevel(shape: Shape): number | null {
  if (boxesAt(shape, null) <= OPEN_BOXES && drawable(shape, null)) return null
  let level = 0
  while (level < deepest(shape) && boxesAt(shape, level + 1) <= OPEN_BOXES && drawable(shape, level + 1)) level++
  return drawable(shape, level) ? level : -1
}

/**
 * The value with what a level folds away taken out. Mermaid would parse it all and then not
 * draw it, which costs as much as drawing it. A folded box keeps its keys, each holding null,
 * so the row it hangs from still says how many it holds.
 */
export function pruned(value: unknown, level: number | null): unknown {
  if (level === null) return value
  const walk = (v: unknown, depth: number): unknown => {
    if (!isBox(v)) return v
    if (depth > level) return Array.isArray(v) ? v.map(() => null) : Object.fromEntries(Object.keys(v).map((k) => [k, null]))
    return Array.isArray(v) ? v.map((c) => walk(c, depth + 1)) : Object.fromEntries(Object.entries(v).map(([k, c]) => [k, walk(c, depth + 1)]))
  }
  return walk(value, 0)
}

/** Strict JSON for any value the parsers give: big integers as numbers where they fit and as
 * text where they don't, and nothing (an empty file) as null. */
export function asJson(value: unknown): string {
  const text = JSON.stringify(value, (_k, v: unknown) => {
    if (typeof v !== 'bigint') return v
    return Number.isSafeInteger(Number(v)) ? Number(v) : v.toString()
  })
  return text === undefined ? 'null' : text
}

/** The Mermaid text for a value, left to right. */
export function diagramText(value: unknown): string {
  return `json\ndirection LR\n\n${asJson(value)}`
}

/** What the bar says about a drawing. */
export function drawingSummary(shape: Shape, level: number | null): string {
  const total = boxesAt(shape, null)
  const drawn = boxesAt(shape, level)
  const rows = rowsAt(shape, level)
  const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`
  const boxes = drawn === total ? plural(total, 'box', 'boxes') : `${drawn.toLocaleString()} of ${plural(total, 'box', 'boxes')}`
  return `${boxes} · ${plural(rows, 'row', 'rows')}`
}

/** The drawing's size in pixels, from the width and height Mermaid writes on its <svg>. */
export function sizeOf(svg: string): { width: number; height: number } {
  const head = svg.slice(0, svg.indexOf('>') + 1)
  const num = (name: string) => Number(new RegExp(`\\s${name}="([\\d.]+)"`).exec(head)?.[1] ?? 0)
  return { width: num('width'), height: num('height') }
}
