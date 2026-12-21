import { scalar } from './structured'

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
 * so the row it hangs from still says how many it holds. Boxes in open stay whole, by path.
 */
export function pruned(value: unknown, level: number | null, open: ReadonlySet<string> = new Set()): unknown {
  if (level === null) return value
  const walk = (v: unknown, depth: number, path: string): unknown => {
    if (!isBox(v)) return v
    if (depth > level && !open.has(path)) return Array.isArray(v) ? v.map(() => null) : Object.fromEntries(Object.keys(v).map((k) => [k, null]))
    return Array.isArray(v)
      ? v.map((c, i) => walk(c, depth + 1, indexPath(path, i)))
      : Object.fromEntries(Object.entries(v).map(([k, c]) => [k, walk(c, depth + 1, keyPath(path, k))]))
  }
  return walk(value, 0, ROOT)
}

/** The rows drawn at a level with the boxes in open kept open too. */
export function rowsDrawn(value: unknown, level: number | null, open: ReadonlySet<string>): number {
  let rows = 0
  const walk = (v: unknown, depth: number, path: string) => {
    if (!isBox(v) || (level !== null && depth > level && !open.has(path))) return
    const entries = Object.entries(v)
    rows += entries.length
    for (const [k, c] of entries) walk(c, depth + 1, Array.isArray(v) ? indexPath(path, Number(k)) : keyPath(path, k))
  }
  walk(value, 0, ROOT)
  return rows
}

// Paths, as Mermaid's json diagram writes them in a class or fold statement: $ for the top,
// then .key for a key that is an identifier, ["a key"] for one that isn't, and [0] for an item.
// The same rules as its keyPath and indexPath.
const ROOT = '$'
const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/

export function keyPath(parent: string, key: string): string {
  const base = parent === ROOT ? '' : parent
  // A top-level key "$" is quoted, or its path would be the top's.
  if (!IDENTIFIER.test(key) || (base === '' && key === ROOT)) return `${base}[${JSON.stringify(key)}]`
  return base === '' ? key : `${base}.${key}`
}

export const indexPath = (parent: string, index: number) => `${parent}[${index}]`

/** A row to paint: its path, and the boxes above it, which must be open for it to show. */
export interface Mark {
  path: string
  boxes: string[]
}

/** The rows whose key or value holds the text, case ignored, as the tree's search finds them. */
export function matching(value: unknown, query: string): Mark[] {
  const q = query.trim().toLowerCase()
  const out: Mark[] = []
  if (!q) return out
  const walk = (v: unknown, path: string, boxes: string[]) => {
    if (!isBox(v)) return
    const inside = path === ROOT ? boxes : [...boxes, path]
    for (const [k, c] of Object.entries(v)) {
      const p = Array.isArray(v) ? indexPath(path, Number(k)) : keyPath(path, k)
      if (k.toLowerCase().includes(q) || (!isContainer(c) && scalar(c).toLowerCase().includes(q))) out.push({ path: p, boxes: inside })
      walk(c, p, inside)
    }
  }
  walk(value, ROOT, [])
  return out
}

/** What one version of a file changed in its data from the version before. */
export interface Changes {
  changed: Mark[]
  added: Mark[]
  /** Keys and items gone, each counted once with all that was under it. */
  removed: number
}

const isContainer = (v: unknown): v is Record<string, unknown> | unknown[] => v !== null && typeof v === 'object' && !(v instanceof Date)
const kindOf = (v: unknown) => (Array.isArray(v) ? 'array' : isContainer(v) ? 'object' : 'scalar')

/**
 * The rows of after that differ from before. Objects are compared key by key, whatever their
 * order; lists item by item. A row whose value changed kind (a list that became a string) is
 * changed, not looked inside.
 */
export function changesBetween(before: unknown, after: unknown): Changes {
  const out: Changes = { changed: [], added: [], removed: 0 }
  const compare = (b: unknown, a: unknown, path: string, boxes: string[]) => {
    if (kindOf(a) !== kindOf(b)) {
      out.changed.push({ path, boxes })
      return
    }
    if (!isContainer(a) || !isContainer(b)) {
      if (scalar(a) !== scalar(b) || typeof a !== typeof b) out.changed.push({ path, boxes })
      return
    }
    const inside = path === ROOT ? boxes : [...boxes, path]
    const old = b as Record<string, unknown>
    for (const [k, c] of Object.entries(a)) {
      const p = Array.isArray(a) ? indexPath(path, Number(k)) : keyPath(path, k)
      if (Object.hasOwn(old, k)) compare(old[k], c, p, inside)
      else out.added.push({ path: p, boxes: inside })
    }
    for (const k of Object.keys(old)) if (!Object.hasOwn(a, k)) out.removed++
  }
  compare(before, after, ROOT, [])
  return out
}

/** Colours for painted rows, from the theme: rose for changes, teal for matches. */
const PAINT = {
  light: { changed: 'fill:#f8dbe7,stroke:#cb0162', match: 'fill:#d3e7ec,stroke:#1a5b6e' },
  dark: { changed: 'fill:#4d1f33,stroke:#e24a8a', match: 'fill:#173d47,stroke:#5ba3b8' },
}

/**
 * The statements that paint rows and keep their boxes open. A match is painted after a change,
 * so the search wins where a row is both.
 */
export function markStatements(changes: Mark[], matches: Mark[], open: ReadonlySet<string>, dark: boolean): string[] {
  const paint = PAINT[dark ? 'dark' : 'light']
  const out = [...[...open].map((p) => `${p}@{ view: expanded }`)]
  if (changes.length) out.push(`classDef changed ${paint.changed}`, ...changes.map((m) => `class ${m.path} changed`))
  if (matches.length) out.push(`classDef match ${paint.match}`, ...matches.map((m) => `class ${m.path} match`))
  return out
}

/** The boxes to keep open so marked rows show: those above them. */
export const boxesAbove = (marks: Mark[]) => new Set(marks.flatMap((m) => m.boxes))

/** Strict JSON for any value the parsers give: big integers as numbers where they fit and as
 * text where they don't, and nothing (an empty file) as null. */
export function asJson(value: unknown): string {
  const text = JSON.stringify(value, (_k, v: unknown) => {
    if (typeof v !== 'bigint') return v
    return Number.isSafeInteger(Number(v)) ? Number(v) : v.toString()
  })
  return text === undefined ? 'null' : text
}

/** The Mermaid text for a value, left to right, with any statements after it. */
export function diagramText(value: unknown, statements: string[] = []): string {
  return `json\ndirection LR\n\n${asJson(value)}${statements.length ? `\n\n${statements.join('\n')}` : ''}`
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
