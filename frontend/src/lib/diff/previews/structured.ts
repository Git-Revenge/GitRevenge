import { parse as parseToml } from 'smol-toml'
import { parseAllDocuments } from 'yaml'

export type Parsed = { ok: true; value: unknown } | { ok: false; error: string }

/** The structured format a path is in, or null. */
export function formatOf(path: string): 'json' | 'yaml' | 'toml' | null {
  if (/\.(json|jsonc|webmanifest)$/i.test(path)) return 'json'
  if (/\.(ya?ml)$/i.test(path)) return 'yaml'
  if (/\.toml$/i.test(path)) return 'toml'
  return null
}

/**
 * Whether a JSON file may hold comments and trailing commas, as the editors and tools that
 * read it allow: .jsonc files, TypeScript's and JavaScript's project files, VS Code's settings
 * and dev containers. Any other .json file stays strict, so a stray comment in a
 * package.json still shows as the error it is.
 */
export function allowsComments(path: string): boolean {
  const p = path.replace(/\\/g, '/')
  return (
    /\.jsonc$/i.test(p) ||
    /(^|\/)(tsconfig(\.[^/]+)?|jsconfig)\.json$/i.test(p) ||
    /(^|\/)\.vscode\/[^/]+\.json$/i.test(p) ||
    /(^|\/)\.devcontainer(\/devcontainer)?\.json$/i.test(p)
  )
}

/**
 * JSON with comments and trailing commas turned into plain JSON. Each comment becomes spaces,
 * keeping its line breaks, so JSON.parse's positions still point into the file as written.
 * Text inside strings is never touched, "//" and "/*" included.
 */
export function stripJsonComments(text: string): string {
  const out: string[] = []
  let i = 0
  let from = 0
  const blank = (end: number) => {
    out.push(text.slice(from, i), text.slice(i, end).replace(/[^\n]/g, ' '))
    i = from = end
  }
  while (i < text.length) {
    const c = text[i]
    if (c === '"') {
      i++
      while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1
      i++
    } else if (c === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i)
      blank(end < 0 ? text.length : end)
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      blank(end < 0 ? text.length : end + 2)
    } else if (c === ',') {
      // A comma with only white space, or comments, before the next } or ] is a trailing one.
      let j = i + 1
      for (;;) {
        while (j < text.length && /\s/.test(text[j])) j++
        if (text[j] === '/' && text[j + 1] === '/') {
          const end = text.indexOf('\n', j)
          j = end < 0 ? text.length : end
        } else if (text[j] === '/' && text[j + 1] === '*') {
          const end = text.indexOf('*/', j + 2)
          j = end < 0 ? text.length : end + 2
        } else break
      }
      if (text[j] === '}' || text[j] === ']') blank(i + 1)
      else i++
    } else {
      i++
    }
  }
  out.push(text.slice(from))
  return out.join('')
}

/** Parses a JSON, YAML or TOML file. A YAML file with several documents is a list of them. */
export function parseStructured(path: string, text: string): Parsed {
  try {
    switch (formatOf(path)) {
      case 'json':
        return { ok: true, value: JSON.parse(allowsComments(path) ? stripJsonComments(text) : text) }
      case 'toml':
        return { ok: true, value: parseToml(text) }
      case 'yaml': {
        const docs = parseAllDocuments(text)
        const list = Array.isArray(docs) ? docs : [docs]
        const bad = list.find((d) => d.errors.length)
        if (bad) return { ok: false, error: bad.errors[0].message }
        const values = list.map((d) => d.toJS())
        return { ok: true, value: values.length === 1 ? values[0] : values }
      }
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
  return { ok: false, error: 'Not a structured data file.' }
}

/** One line of the tree: a key and either a scalar or the size of a container. */
export interface Node {
  /** Unique path, e.g. "$.dependencies.yaml", "$.items[2]" or "$.packages[\"node_modules/x\"]". */
  id: string
  parent: string | null
  depth: number
  key: string
  container: boolean
  /** "{3}" or "[12]" for containers, else the scalar as text. */
  summary: string
  kind: 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null' | 'other'
}

function kindOf(v: unknown): Node['kind'] {
  if (v === null || v === undefined) return 'null'
  if (Array.isArray(v)) return 'array'
  if (v instanceof Date) return 'string'
  const t = typeof v
  if (t === 'object') return 'object'
  if (t === 'string' || t === 'number' || t === 'boolean') return t
  if (t === 'bigint') return 'number'
  return 'other'
}

/** A scalar as the tree shows it: strings quoted, dates as ISO text. */
export function scalar(v: unknown): string {
  if (v === null || v === undefined) return 'null'
  if (v instanceof Date) return v.toISOString()
  if (typeof v === 'string') return JSON.stringify(v)
  return String(v)
}

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/

/** A key's path under its object's: .key for an identifier, ["key"] for anything else, so a
 * key with a dot in it can't be mistaken for two. */
export const childPath = (parent: string, key: string) => (IDENTIFIER.test(key) ? `${parent}.${key}` : `${parent}[${JSON.stringify(key)}]`)

/** One step down: a key of an object or an index of a list. */
export type Step = string | number

/** The steps from the top to a line of the tree. */
export function stepsTo(nodes: Node[], id: string): Step[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const steps: Step[] = []
  for (let n = byId.get(id); n?.parent; n = byId.get(n.parent)) {
    const parent = byId.get(n.parent)
    steps.unshift(parent?.kind === 'array' ? Number(n.key) : n.key)
  }
  return steps
}

/** The value the steps lead to in value, if they lead anywhere. */
export function valueAt(value: unknown, steps: Step[]): { found: true; value: unknown } | { found: false } {
  let v = value
  for (const step of steps) {
    if (v === null || typeof v !== 'object' || v instanceof Date || Array.isArray(v) !== (typeof step === 'number') || !Object.hasOwn(v, step)) return { found: false }
    v = (v as Record<string | number, unknown>)[step]
  }
  return { found: true, value: v }
}

/** Steps as the bar names them: packages › node_modules/mermaid › [0]. */
export const stepsLabel = (steps: Step[]) => steps.map((s) => (typeof s === 'number' ? `[${s}]` : s)).join(' › ')

/** Flattens a value into tree lines in document order, up to max lines. */
export function flatten(value: unknown, max = 50_000): Node[] {
  const out: Node[] = []
  const walk = (v: unknown, id: string, parent: string | null, depth: number, key: string) => {
    if (out.length >= max) return
    const kind = kindOf(v)
    if (kind === 'object' || kind === 'array') {
      const entries: [string, unknown][] =
        kind === 'array' ? (v as unknown[]).map((x, i) => [String(i), x]) : Object.entries(v as Record<string, unknown>)
      out.push({ id, parent, depth, key, container: true, summary: kind === 'array' ? `[${entries.length}]` : `{${entries.length}}`, kind })
      for (const [k, child] of entries) walk(child, kind === 'array' ? `${id}[${k}]` : childPath(id, k), id, depth + 1, k)
    } else {
      out.push({ id, parent, depth, key, container: false, summary: scalar(v), kind })
    }
  }
  walk(value, '$', null, 0, '')
  return out
}

/**
 * The lines to show: with a query, the lines whose key or value contains it plus their
 * ancestors (collapsed ones open); without one, everything not inside a collapsed node.
 */
export function visibleNodes(nodes: Node[], collapsed: ReadonlySet<string>, query: string): Node[] {
  const q = query.trim().toLowerCase()
  if (q) {
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const keep = new Set<string>()
    for (const n of nodes) {
      if (n.key.toLowerCase().includes(q) || (!n.container && n.summary.toLowerCase().includes(q))) {
        for (let p: Node | undefined = n; p && !keep.has(p.id); p = p.parent ? byId.get(p.parent) : undefined) keep.add(p.id)
      }
    }
    return nodes.filter((n) => keep.has(n.id))
  }
  const hidden = new Set<string>()
  return nodes.filter((n) => {
    if (n.parent && (hidden.has(n.parent) || collapsed.has(n.parent))) {
      hidden.add(n.id)
      return false
    }
    return true
  })
}
