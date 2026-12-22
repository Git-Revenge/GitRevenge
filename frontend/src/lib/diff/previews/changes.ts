import { indexPath, isContainer, keyPath, ROOT, type Mark } from './diagram'
import { scalar, type Step } from './structured'

// What one version of a data file changed from the version before, as the diagram draws it
// (#1401): the latest data with the rows taken out put back where they were, and each changed
// value reading "old → new". Only data counts: the order of keys, quotes and comments don't.

/** The latest data and the version before in one value, with where they differ. */
export interface Comparison {
  /** What to draw. The latest value itself when nothing differs. */
  value: unknown
  changed: Mark[]
  added: Mark[]
  /** Keys and items taken out that are drawn, each once with all that was under it. */
  removed: Mark[]
  /** How many were taken out, drawn or not. */
  removedCount: number
  /** Every object and list taken out, those inside another included. */
  gone: Set<string>
  /** The number an item has in its own version, where the rows put back would shift it. */
  numbers: Map<string, number>
  /** How many keys or items an object or list has now, where rows put back would add to it. */
  sizes: Map<string, string>
}

/** The most pairs of items weighed to line two lists up. Past this they pair by position. */
const MAX_EQUAL_PAIRS = 4_000_000
const MAX_CLOSE_PAIRS = 100_000
/** Items at least this alike are one item that changed. */
const ALIKE = 0.5
/** Keys that say which item an object is. */
const NAMES = ['id', 'key', 'name']

const kindOf = (v: unknown) => (Array.isArray(v) ? 'array' : isContainer(v) ? 'object' : 'scalar')
const sameScalar = (a: unknown, b: unknown) => typeof a === typeof b && scalar(a) === scalar(b)

/** A number for each value, the same for equal data. */
type Same = (v: unknown) => number

/** Numbers values so equal ones compare at once, however deep. Each is read only once. */
function numbering(): Same {
  const ids = new Map<string, number>()
  const seen = new Map<object, number>()
  const same: Same = (v) => {
    const box = isContainer(v)
    const known = box ? seen.get(v) : undefined
    if (known !== undefined) return known
    let text: string
    if (Array.isArray(v)) text = `[${v.map(same).join()}`
    else if (box)
      text = `{${Object.keys(v)
        .sort()
        .map((k) => `${JSON.stringify(k)}:${same((v as Record<string, unknown>)[k])}`)
        .join()}`
    else text = `${typeof v} ${scalar(v)}`
    let id = ids.get(text)
    if (id === undefined) ids.set(text, (id = ids.size))
    if (box) seen.set(v, id)
    return id
  }
  return same
}

/** An item of the drawn list: its place in the version before, in the latest, or in both. */
interface Item {
  was?: number
  now?: number
}

/** The pairs, in order in both lists, whose weights add up to the most; 0 is never paired. */
function bestPairs(n: number, m: number, weight: (i: number, j: number) => number): [number, number][] {
  const w = m + 1
  const best = new Float64Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) {
      const pair = weight(i, j)
      best[i * w + j] = Math.max(best[(i + 1) * w + j], best[i * w + j + 1], pair ? pair + best[(i + 1) * w + j + 1] : 0)
    }
  const out: [number, number][] = []
  for (let i = 0, j = 0; i < n && j < m; ) {
    const pair = weight(i, j)
    if (pair && best[i * w + j] === pair + best[(i + 1) * w + j + 1]) out.push([i++, j++])
    else if (best[i * w + j] === best[(i + 1) * w + j]) i++
    else j++
  }
  return out
}

/** Whether two objects' own names say they're the same item, or that they aren't. */
function named(a: Record<string, unknown>, b: Record<string, unknown>): 'same' | 'other' | null {
  const k = NAMES.find((k) => Object.hasOwn(a, k) && Object.hasOwn(b, k) && !isContainer(a[k]) && !isContainer(b[k]))
  return k === undefined ? null : sameScalar(a[k], b[k]) ? 'same' : 'other'
}

/** How alike two objects or two lists are: 0 to 1, and more when they have the same name. */
function likeness(a: unknown, b: unknown, same: Same): number {
  if (!isContainer(a) || kindOf(a) !== kindOf(b)) return 0
  const x = a as Record<string, unknown>
  const y = b as Record<string, unknown>
  const keys = Object.keys(x)
  let alike = 0
  for (const k of keys) {
    if (!Object.hasOwn(y, k)) continue
    if (same(x[k]) === same(y[k])) alike++
    else if (isContainer(x[k]) && kindOf(x[k]) === kindOf(y[k])) alike += 0.25
  }
  const share = alike / Math.max(1, keys.length, Object.keys(y).length)
  return !Array.isArray(a) && named(x, y) === 'same' ? 1 + share : share
}

/**
 * Two lists lined up: equal items first, then between them the ones alike enough to be one
 * item that changed. What's left between two pairs is matched one for one when there are as
 * many on each side, as a changed string is, unless their names say they're different items.
 */
function lineUp(old: unknown[], now: unknown[], same: Same): Item[] {
  let start = 0
  while (start < old.length && start < now.length && same(old[start]) === same(now[start])) start++
  let end = 0
  while (end < old.length - start && end < now.length - start && same(old[old.length - 1 - end]) === same(now[now.length - 1 - end])) end++

  const out: Item[] = Array.from({ length: start }, (_, i) => ({ was: i, now: i }))
  type Range = [from: number, to: number, from2: number, to2: number]
  /** Goes through a range by the pairs in it, giving what lies between two of them to rest. */
  const through = ([a, b, c, d]: Range, pairs: [number, number][], rest: (r: Range) => void) => {
    let i = a
    let j = c
    for (const [p, q] of pairs) {
      rest([i, a + p, j, c + q])
      out.push({ was: a + p, now: c + q })
      i = a + p + 1
      j = c + q + 1
    }
    rest([i, b, j, d])
  }
  const leftOver = ([a, b, c, d]: Range) => {
    const other = (i: number) => {
      const x = old[a + i]
      const y = now[c + i]
      return kindOf(x) === 'object' && kindOf(y) === 'object' && named(x as Record<string, unknown>, y as Record<string, unknown>) === 'other'
    }
    if (b - a === d - c) {
      for (let i = 0; i < b - a; i++) out.push(...(other(i) ? [{ was: a + i }, { now: c + i }] : [{ was: a + i, now: c + i }]))
      return
    }
    for (let i = a; i < b; i++) out.push({ was: i })
    for (let j = c; j < d; j++) out.push({ now: j })
  }
  const alike = (r: Range) => {
    const [a, b, c, d] = r
    if (a === b || c === d || (b - a) * (d - c) > MAX_CLOSE_PAIRS) return leftOver(r)
    const weights = new Float64Array((b - a) * (d - c))
    for (let i = a; i < b; i++)
      for (let j = c; j < d; j++) {
        const l = likeness(old[i], now[j], same)
        weights[(i - a) * (d - c) + j - c] = l >= ALIKE ? l : 0
      }
    through(r, bestPairs(b - a, d - c, (i, j) => weights[i * (d - c) + j]), leftOver)
  }

  const middle: Range = [start, old.length - end, start, now.length - end]
  const [a, b, c, d] = middle
  if ((b - a) * (d - c) > MAX_EQUAL_PAIRS) {
    for (let i = 0; i < Math.max(b - a, d - c); i++) out.push({ ...(a + i < b ? { was: a + i } : {}), ...(c + i < d ? { now: c + i } : {}) })
  } else {
    const x = old.slice(a, b).map(same)
    const y = now.slice(c, d).map(same)
    through(middle, a === b || c === d ? [] : bestPairs(x.length, y.length, (i, j) => (x[i] === y[j] ? 1 : 0)), alike)
  }
  for (let i = end; i > 0; i--) out.push({ was: old.length - i, now: now.length - i })
  return out
}

/** How Mermaid writes an object or a list in the row it hangs from. */
function summary(v: object, size = Object.keys(v).length): string {
  const count = (one: string) => `${size} ${size === 1 ? one : `${one}s`}`
  return Array.isArray(v) ? `[${count('item')}]` : `{${count('key')}}`
}

/** "old → new". Strings are quoted only where it would otherwise not show what changed. */
function arrow(b: unknown, a: unknown): string {
  const quoted = typeof a !== typeof b || a === '' || b === ''
  const show = (v: unknown) => (isContainer(v) ? summary(v) : typeof v === 'string' && !quoted ? v : scalar(v))
  return `${show(b)} → ${show(a)}`
}

/** The keys of both, in the latest's order, each one taken out after the key it followed. */
function keysInPlace(old: Record<string, unknown>, now: Record<string, unknown>): string[] {
  const after = new Map<string | null, string[]>()
  let last: string | null = null
  for (const k of Object.keys(old)) {
    if (Object.hasOwn(now, k)) last = k
    else if (after.has(last)) after.get(last)!.push(k)
    else after.set(last, [k])
  }
  return [...(after.get(null) ?? []), ...Object.keys(now).flatMap((k) => [k, ...(after.get(k) ?? [])])]
}

/**
 * Compares two versions of a file's data. A row whose value changed kind (a list that became a
 * string) is changed, not looked inside. withRemoved false counts the rows taken out without
 * drawing them.
 */
export function compare(before: unknown, after: unknown, withRemoved = true): Comparison {
  const same = numbering()
  const out: Comparison = { value: after, changed: [], added: [], removed: [], removedCount: 0, gone: new Set(), numbers: new Map(), sizes: new Map() }

  const takeOut = (v: unknown, path: string, boxes: string[]) => {
    out.removedCount++
    if (!withRemoved) return
    out.removed.push({ path, boxes })
    const inside = (v: unknown, path: string) => {
      if (!isContainer(v)) return
      out.gone.add(path)
      for (const [k, c] of Object.entries(v)) inside(c, Array.isArray(v) ? indexPath(path, Number(k)) : keyPath(path, k))
    }
    inside(v, path)
  }

  const walk = (b: unknown, a: unknown, path: string, boxes: string[]): unknown => {
    if (same(a) === same(b)) return a
    if (kindOf(a) !== kindOf(b) || !isContainer(a) || !isContainer(b)) {
      out.changed.push({ path, boxes })
      // A value that became an object or a list has a box to draw, and no room for the old one.
      return isContainer(a) ? a : arrow(b, a)
    }
    const inside = path === ROOT ? boxes : [...boxes, path]
    const size = Object.keys(a).length
    let drawn: unknown[] | Record<string, unknown>
    if (Array.isArray(a) && Array.isArray(b)) {
      const list: unknown[] = []
      for (const { was, now } of lineUp(b, a, same)) {
        if (now === undefined && !withRemoved) {
          takeOut(b[was!], indexPath(path, was!), inside)
          continue
        }
        const p = indexPath(path, list.length)
        const number = now ?? was!
        if (number !== list.length) out.numbers.set(p, number)
        if (now === undefined) takeOut(b[was!], p, inside)
        else if (was === undefined) out.added.push({ path: p, boxes: inside })
        list.push(now === undefined ? b[was!] : was === undefined ? a[now] : walk(b[was], a[now], p, inside))
      }
      drawn = list
    } else {
      const old = b as Record<string, unknown>
      const now = a as Record<string, unknown>
      const entries: [string, unknown][] = []
      for (const k of keysInPlace(old, now)) {
        const p = keyPath(path, k)
        if (!Object.hasOwn(now, k)) {
          takeOut(old[k], p, inside)
          if (withRemoved) entries.push([k, old[k]])
        } else if (Object.hasOwn(old, k)) entries.push([k, walk(old[k], now[k], p, inside)])
        else {
          out.added.push({ path: p, boxes: inside })
          entries.push([k, now[k]])
        }
      }
      drawn = Object.fromEntries(entries)
    }
    if (Object.keys(drawn).length !== size) out.sizes.set(path, summary(a, size))
    return drawn
  }
  out.value = walk(before, after, ROOT, [])
  return out
}

/**
 * The value in the version before that the steps lead to in the latest. An item of a list is
 * the one it lines up with, wherever it was.
 */
export function valueBefore(before: unknown, after: unknown, steps: Step[]): { found: true; value: unknown } | { found: false } {
  const same = numbering()
  let b = before
  let a = after
  for (const step of steps) {
    if (!isContainer(a) || !isContainer(b) || kindOf(a) !== kindOf(b)) return { found: false }
    const was = Array.isArray(a) && Array.isArray(b) ? lineUp(b, a, same).find((i) => i.now === step)?.was : step
    if (was === undefined || !Object.hasOwn(b, was)) return { found: false }
    b = (b as Record<string | number, unknown>)[was]
    a = (a as Record<string | number, unknown>)[step]
  }
  return { found: true, value: b }
}

const unescaped = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

/**
 * Puts right what the rows drawn back in would have a drawing say. Mermaid numbers a list's
 * items and counts what a box holds by what it draws; here each item keeps the number it has in
 * its own version, and a count is of what's there now. It also styles the box of a removed
 * object but not the row it hangs from, which is struck through here to match.
 */
export function corrected(svg: string, c: Comparison, mute: string): string {
  if (!c.numbers.size && !c.sizes.size && !c.gone.size) return svg
  const text = (part: string, cls: string, to: (was: string) => string) =>
    part.replace(new RegExp(`(<text class="${cls}"[^>]*>)([^<]*)(</text>)`), (_m, open: string, was: string, close: string) => open + to(was) + close)
  // Each box up to its first row, then each row.
  return svg.replace(/<g class="json-(box|row)" data-id="([^"]*)"[\s\S]*?(?=<g class="json-(?:box|row)"|$)/g, (part: string, kind: string, id: string) => {
    const path = unescaped(id)
    const number = c.numbers.get(path)
    if (kind === 'box') {
      // A box is headed key[2], or 1[2] for an item of a list's item 1.
      const above = path.replace(/\[\d+\]$/, '')
      const outer = /\[\d+\]$/.test(path) && /\[\d+\]$/.test(above) ? c.numbers.get(above) : undefined
      if (number === undefined && outer === undefined) return part
      return text(part, 'json-header', (was) => {
        const inner = number === undefined ? was : was.replace(/\[\d+\]$/, `[${number}]`)
        return outer === undefined ? inner : inner.replace(/^\d+(?=\[\d+\]$)/, String(outer))
      })
    }
    let row = part
    if (number !== undefined) row = text(row, 'json-key json-index', () => String(number))
    const size = c.sizes.get(path)
    if (size !== undefined) row = text(row, 'json-value json-(?:summary|empty)', () => size)
    if (c.gone.has(path)) {
      row = row.replace(/<text ([^>]*)>/g, (tag: string, attrs: string) =>
        attrs.includes('text-decoration=') ? tag : `<text ${attrs.replace(/fill="[^"]*"/, `fill="${mute}"`)} text-decoration="line-through">`,
      )
    }
    return row
  })
}
