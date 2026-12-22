import type { Look } from '../../markdown/diagramLook.svelte'
import { isContainer } from './diagram'
import { scalar } from './structured'

// Files that mean a graph (#1386): a workflow's jobs with the ones each needs, and a Compose
// file's services with the ones each depends on. What's worth seeing in them is what runs before
// what, not the shape of their keys, so they're read into boxes and arrows and drawn as a
// flowchart, beside the tree and the diagram every data file has.

/** One job or service. */
export interface Box {
  /** Its key in the file: what needs and depends_on name it by. */
  id: string
  title: string
  /** What's said under the title, a line each. */
  lines: string[]
  /** All the file says about it, for telling whether it changed; undefined for one that's
   * named but isn't in the file. */
  data?: unknown
}

/** from runs or starts first, and to waits for it. */
export interface Arrow {
  from: string
  to: string
  label: string
}

export interface Meaning {
  kind: 'jobs' | 'services'
  boxes: Box[]
  arrows: Arrow[]
  /** What starts a workflow, as its on: names it. */
  starts: string[]
}

/** The most boxes and arrows one drawing holds: past this it can't be read. */
export const MAX_BOXES = 200
export const MAX_ARROWS = 400

/** The longest a line in a box gets before it's cut. */
const MAX_LINE = 44

type Obj = Record<string, unknown>
const isObject = (v: unknown): v is Obj => isContainer(v) && !Array.isArray(v)
const textOf = (v: unknown) => (typeof v === 'string' ? v : isContainer(v) || v === null || v === undefined ? '' : scalar(v))
/** An expression without the marks around it: matrix.os for ${{ matrix.os }}. */
const bare = (s: string) => s.replace(/\$\{\{\s*(.*?)\s*\}\}/g, '$1')
const clip = (s: string) => {
  const one = s.replace(/\s+/g, ' ').trim()
  const chars = [...one]
  return chars.length > MAX_LINE ? `${chars.slice(0, MAX_LINE - 1).join('')}…` : one
}
/** A value that may be one thing or a list of them, as texts. */
const several = (v: unknown): string[] => (Array.isArray(v) ? v : [v]).map(textOf).filter(Boolean)

/**
 * What a file means, or null when it's only data. Both its name and what it holds must fit: a
 * workflow is a file in .github/workflows (Gitea's and Forgejo's folders too, which run the same
 * files) with jobs, and a Compose file one of the names Compose looks for, or a variant of one
 * such as compose.dev.yaml, with services.
 */
export function meaningOf(path: string, value: unknown): Meaning | null {
  if (!isObject(value)) return null
  const p = path.replace(/\\/g, '/')
  if (/(^|\/)\.(github|gitea|forgejo)\/workflows\/[^/]+\.ya?ml$/i.test(p)) return workflow(value)
  if (/(^|\/)(docker-)?compose([.-][^/]+)?\.ya?ml$/i.test(p)) return compose(value)
  return null
}

function workflow(value: Obj): Meaning | null {
  if (!isObject(value.jobs)) return null
  const boxes: Box[] = []
  const arrows: Arrow[] = []
  for (const [id, job] of Object.entries(value.jobs)) {
    if (!isObject(job)) continue
    const name = textOf(job.name)
    // A name with an expression in it is only known when it runs.
    const title = name && !name.includes('${{') ? name : id
    const lines = title === id ? [] : [id]
    const calls = textOf(job.uses)
    if (calls) lines.push(`calls ${calls}`)
    else {
      const on = isObject(job['runs-on']) ? several(job['runs-on'].group ?? job['runs-on'].labels) : several(job['runs-on'])
      const steps = Array.isArray(job.steps) ? job.steps.length : 0
      const parts = [bare(on.join(', ')), steps ? `${steps} ${steps === 1 ? 'step' : 'steps'}` : '']
      if (parts.some(Boolean)) lines.push(parts.filter(Boolean).join(' · '))
    }
    const matrix = isObject(job.strategy) ? job.strategy.matrix : undefined
    if (isObject(matrix)) {
      const over = Object.keys(matrix).filter((k) => k !== 'include' && k !== 'exclude')
      lines.push(over.length ? `for each ${over.join(', ')}` : 'a matrix')
    } else if (textOf(matrix)) lines.push('a matrix')
    if (textOf(job.if)) lines.push(`if ${bare(textOf(job.if))}`)
    boxes.push({ id, title: clip(title), lines: lines.map(clip), data: job })
    for (const from of new Set(several(job.needs))) arrows.push({ from, to: id, label: '' })
  }
  const on = value.on
  const starts = isObject(on) ? Object.keys(on) : several(on)
  return finished('jobs', boxes, arrows, starts)
}

/** How a service waits, in words. The usual way, for it to have started, goes unsaid. */
const CONDITIONS: Record<string, string> = { service_healthy: 'healthy', service_completed_successfully: 'finished' }

function compose(value: Obj): Meaning | null {
  if (!isObject(value.services)) return null
  const boxes: Box[] = []
  const arrows: Arrow[] = []
  for (const [id, raw] of Object.entries(value.services)) {
    if (raw !== null && !isObject(raw)) continue
    const service = merged(raw ?? {})
    const lines: string[] = []
    if (textOf(service.image)) lines.push(textOf(service.image))
    if (service.build !== undefined && service.build !== null) {
      const context = isObject(service.build) ? textOf(merged(service.build).context) || '.' : textOf(service.build)
      lines.push(`built from ${context}`)
    }
    const ports = Array.isArray(service.ports) ? service.ports.map((port) => (isObject(port) ? [textOf(port.published), textOf(port.target)].filter(Boolean).join(':') : textOf(port))).filter(Boolean) : []
    if (ports.length) lines.push(`${ports.length === 1 ? 'port' : 'ports'} ${ports.join(', ')}`)
    const profiles = several(service.profiles)
    if (profiles.length) lines.push(`only with ${profiles.join(' or ')}`)
    boxes.push({ id, title: clip(id), lines: lines.map(clip), data: service })
    if (isObject(service.depends_on)) {
      for (const [from, how] of Object.entries(merged(service.depends_on))) {
        const said = isObject(how) ? [CONDITIONS[textOf(merged(how).condition)] ?? '', merged(how).required === false ? 'optional' : ''].filter(Boolean).join(', ') : ''
        arrows.push({ from, to: id, label: said })
      }
    } else for (const from of new Set(several(service.depends_on))) arrows.push({ from, to: id, label: '' })
  }
  return finished('services', boxes, arrows, [])
}

/** An object with what its << keys bring in, as Compose reads it: its own keys win, then the
 * first one merged. The parser leaves << as a key of its own. */
function merged(o: Obj, depth = 0): Obj {
  if (!Object.hasOwn(o, '<<') || depth > 20) return o
  const { '<<': from, ...own } = o
  const parts = (Array.isArray(from) ? from : [from]).filter(isObject).map((x) => merged(x, depth + 1))
  return Object.assign({}, ...parts.reverse(), own) as Obj
}

/** Adds a box for each one that's named but isn't in the file. Null when there's nothing. */
function finished(kind: Meaning['kind'], boxes: Box[], arrows: Arrow[], starts: string[]): Meaning | null {
  if (!boxes.length) return null
  const known = new Set(boxes.map((b) => b.id))
  for (const { from } of arrows) {
    if (known.has(from)) continue
    known.add(from)
    boxes.push({ id: from, title: clip(from), lines: ['not in this file'] })
  }
  return { kind, boxes, arrows, starts }
}

/** The latest and what the version before had that's gone, with what differs between them. */
export interface MeaningChanges {
  /** The latest with the boxes and arrows taken out put back. */
  meaning: Meaning
  changed: Set<string>
  added: Set<string>
  removed: Set<string>
  /** Arrows by arrowKey. */
  addedArrows: Set<string>
  removedArrows: Set<string>
}

export const arrowKey = (a: Arrow) => JSON.stringify([a.from, a.to])

/** Equal data, whatever order its keys are in. */
function same(a: unknown, b: unknown): boolean {
  if (!isContainer(a) || !isContainer(b)) return typeof a === typeof b && !isContainer(a) && !isContainer(b) && scalar(a) === scalar(b)
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const [x, y] = [a as Obj, b as Obj]
  const keys = Object.keys(x)
  return keys.length === Object.keys(y).length && keys.every((k) => Object.hasOwn(y, k) && same(x[k], y[k]))
}

/** What differs from the version before. before is null when that wasn't such a file: then all
 * of this one is new. One that's only named, in either version, isn't there: a job taken out while
 * another still needs it is a removed one. */
export function compareMeaning(before: Meaning | null, now: Meaning): MeaningChanges {
  const was = new Map((before?.boxes ?? []).map((b) => [b.id, b]))
  const is = new Map(now.boxes.map((b) => [b.id, b]))
  const wasArrows = new Map((before?.arrows ?? []).map((a) => [arrowKey(a), a]))
  const isArrows = new Set(now.arrows.map(arrowKey))
  const there = (b?: Box) => b?.data !== undefined
  const goneBoxes = [...was.values()].filter((b) => !is.has(b.id))
  const goneArrows = [...wasArrows].filter(([k]) => !isArrows.has(k))
  return {
    meaning: { ...now, boxes: [...now.boxes, ...goneBoxes], arrows: [...now.arrows, ...goneArrows.map(([, a]) => a)] },
    changed: new Set(now.boxes.filter((b) => there(b) && there(was.get(b.id)) && !same(was.get(b.id)?.data, b.data)).map((b) => b.id)),
    added: new Set(now.boxes.filter((b) => there(b) && !there(was.get(b.id))).map((b) => b.id)),
    removed: new Set([...was.values()].filter((b) => there(b) && !there(is.get(b.id))).map((b) => b.id)),
    addedArrows: new Set([...isArrows].filter((k) => !wasArrows.has(k))),
    removedArrows: new Set(goneArrows.map(([k]) => k)),
  }
}

/** The boxes whose title or lines hold the search's text. */
export function boxesMatching(m: Meaning, query: string): Set<string> {
  const q = query.trim().toLowerCase()
  if (!q) return new Set()
  return new Set(m.boxes.filter((b) => [b.id, b.title, ...b.lines].some((t) => t.toLowerCase().includes(q))).map((b) => b.id))
}

/** Text as a Mermaid label holds it: anything that isn't a letter, a digit or a space goes in by
 * its number, so nothing a file says is read as Mermaid's syntax or as markup. */
export const labelText = (s: string) => [...s].map((c) => (/[\p{L}\p{N} ]/u.test(c) ? c : `#${c.codePointAt(0)};`)).join('')

/** The Mermaid text for the boxes and arrows, left to right, painted with what changed and what
 * the search finds. */
export function flowText(m: Meaning, paint: Look['paint'], changes: MeaningChanges | null, matches: ReadonlySet<string>): string {
  const name = new Map(m.boxes.map((b, i) => [b.id, `n${i}`]))
  const out = ['flowchart LR']
  for (const b of m.boxes) out.push(`${name.get(b.id)}["${[`<b>${labelText(b.title)}</b>`, ...b.lines.map(labelText)].join('<br/>')}"]`)
  for (const a of m.arrows) out.push(`${name.get(a.from)} -->${a.label ? `|"${labelText(a.label)}"|` : ''} ${name.get(a.to)}`)
  const { mute } = paint.removed
  const paintBoxes = (cls: string, style: string, ids: Iterable<string>) => {
    const names = [...ids].map((id) => name.get(id)).filter(Boolean)
    if (names.length) out.push(`classDef ${cls} ${style}`, `class ${names.join(',')} ${cls}`)
  }
  const paintArrows = (style: string, keys: ReadonlySet<string>) => {
    const at = m.arrows.flatMap((a, i) => (keys.has(arrowKey(a)) ? [i] : []))
    if (at.length) out.push(`linkStyle ${at.join(',')} ${style}`)
  }
  paintBoxes('absent', `stroke-dasharray:4 3,color:${mute}`, m.boxes.filter((b) => b.data === undefined).map((b) => b.id))
  if (changes) {
    paintBoxes('changed', `stroke:${paint.changed.stroke},stroke-width:2px`, changes.changed)
    paintBoxes('added', `fill:${paint.added.fill},stroke:${paint.added.stroke}`, changes.added)
    paintBoxes('removed', `fill:none,stroke:${mute},stroke-dasharray:4 3,color:${mute},text-decoration:line-through`, changes.removed)
    paintArrows(`stroke:${paint.added.stroke},stroke-width:2px`, changes.addedArrows)
    paintArrows(`stroke:${mute},stroke-dasharray:4 3`, changes.removedArrows)
  }
  paintBoxes('match', `fill:${paint.match.fill},stroke:${paint.match.stroke}`, matches)
  return out.join('\n')
}

const count = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** What the bar says about a drawing: how many there are, and what starts a workflow. */
export function meaningSummary(m: Meaning): string {
  const here = m.boxes.filter((b) => b.data !== undefined).length
  const parts = [m.kind === 'jobs' ? count(here, 'job', 'jobs') : count(here, 'service', 'services')]
  if (m.starts.length) parts.push(`on ${m.starts.length > 3 ? `${m.starts.slice(0, 3).join(', ')} and ${m.starts.length - 3} more` : m.starts.join(', ')}`)
  return parts.join(' · ')
}

/** The drawing in words, a line for each box, for a screen reader. */
export function inWords(m: Meaning): string[] {
  const titles = new Map(m.boxes.map((b) => [b.id, b.title]))
  return m.boxes.map((b) => {
    const waits = m.arrows.filter((a) => a.to === b.id).map((a) => `${titles.get(a.from)}${a.label ? ` (${a.label})` : ''}`)
    return `${[b.title, ...b.lines].join(', ')}. ${waits.length ? `Waits for ${waits.join(', ')}.` : 'Waits for nothing.'}`
  })
}
