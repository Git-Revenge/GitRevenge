import { LanguageDescription, type LanguageSupport } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { highlightCode } from '@lezer/highlight'
import { codeHighlighter } from '../codeHighlight'

/** One styled piece of a line. cls is a `tok-*` class, or '' for plain text. */
export interface Token {
  text: string
  cls: string
  /** Set on text the diff marks as changed within the line. */
  changed?: boolean
  /** The mark's kind, when it's formatting, a rename or a move rather than a change. */
  kind?: 'format' | 'rename' | 'move'
  /** Which rename it is, from 1, for a rename. */
  rename?: number
  /** Set on text a search found: a history search's text, in a commit's diff (#982). */
  found?: boolean
}

/**
 * Splits a line's tokens where changed text starts and ends, and flags the changed pieces.
 * marks are [from, to) offsets into the line, in UTF-16 code units as JavaScript counts.
 */
export function withMarks(tokens: Token[], marks: readonly ([number, number] | [number, number, 'format' | 'rename' | 'move'] | [number, number, 'format' | 'rename' | 'move', number])[] | undefined): Token[] {
  if (!marks?.length) return tokens
  const sorted = [...marks].sort((a, b) => a[0] - b[0])
  const out: Token[] = []
  let at = 0
  for (const t of tokens) {
    let start = 0
    while (start < t.text.length) {
      const pos = at + start
      const inside = sorted.find(([f, e]) => pos >= f && pos < e)
      const kind = inside?.[2]
      // The piece runs to the next edge of a mark, or the token's end.
      let end = t.text.length
      for (const [f, e] of sorted) {
        if (f > pos && f - at < end) end = f - at
        if (e > pos && e - at < end) end = e - at
      }
      const piece: Token = { text: t.text.slice(start, end), cls: t.cls }
      if (inside) piece.changed = true
      if (kind) piece.kind = kind
      if (inside?.[3]) piece.rename = inside[3]
      out.push(piece)
      start = end
    }
    at += t.text.length
  }
  return out
}

/**
 * Splits a line's tokens where text a search found starts and ends, and flags the found
 * pieces, keeping whatever else each piece was. found is [from, to) offsets into the line.
 */
export function withFound(tokens: Token[], found: readonly { from: number; to: number }[]): Token[] {
  if (!found.length) return tokens
  const out: Token[] = []
  let at = 0
  for (const t of tokens) {
    let start = 0
    while (start < t.text.length) {
      const pos = at + start
      const inside = found.some((f) => pos >= f.from && pos < f.to)
      let end = t.text.length
      for (const f of found) {
        if (f.from > pos && f.from - at < end) end = f.from - at
        if (f.to > pos && f.to - at < end) end = f.to - at
      }
      const piece: Token = { ...t, text: t.text.slice(start, end) }
      if (inside) piece.found = true
      out.push(piece)
      start = end
    }
    at += t.text.length
  }
  return out
}

const cache = new Map<string, Promise<LanguageSupport | null>>()

/** Loads the language for a file name, or null if none matches. Languages load lazily. */
export function languageFor(filename: string): Promise<LanguageSupport | null> {
  const desc = LanguageDescription.matchFilename(languages, filename)
  if (!desc) return Promise.resolve(null)
  let p = cache.get(desc.name)
  if (!p) {
    p = desc.load().catch(() => null)
    cache.set(desc.name, p)
  }
  return p
}

/** Above this size, highlighting is skipped; parsing would stall the UI. */
const MAX_HIGHLIGHT = 1 << 20

/**
 * Highlights text and returns tokens per line. Lines match splitLines(text) by index;
 * terminators are not included in the tokens.
 */
export function highlightLines(text: string, lang: LanguageSupport | null): Token[][] {
  if (!lang || text.length > MAX_HIGHLIGHT) {
    return text.split('\n').map((line) => [{ text: line.replace(/\r$/, ''), cls: '' }])
  }
  const lines: Token[][] = [[]]
  const tree = lang.language.parser.parse(text)
  highlightCode(
    text,
    tree,
    codeHighlighter,
    (t, cls) => lines[lines.length - 1].push({ text: t.replace(/\r$/, ''), cls }),
    () => lines.push([]),
  )
  return lines
}
