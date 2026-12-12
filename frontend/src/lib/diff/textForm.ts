import type * as git from '../../../bindings/github.com/git-revenge/gitrevenge/internal/git/models.js'

// How a file is stored, beyond what it says (#1239): how its lines end and what it's encoded
// in, as the diff's header says them. Quiet by default: a UTF-8 file whose lines end the same
// on both sides says nothing.

type Side = Pick<git.Side, 'exists' | 'eol' | 'charset'>
export type Form = Pick<git.FileContents, 'kind' | 'onlyEndings' | 'storedEndings'> & { old: Side; new: Side }
export type Chip = { label: string; title: string }

const EOL: Record<string, string> = { lf: 'LF', crlf: 'CRLF', mixed: 'Mixed' }
/** A version's endings in a sentence: "CRLF", "LF", or "a mix of CRLF and LF". */
const eolSaid = (e: string) => (e === 'mixed' ? 'a mix of CRLF and LF' : EOL[e])

const CHARSET: Record<string, string> = { 'utf-8-bom': 'UTF-8 with BOM', 'utf-16le': 'UTF-16 LE', 'utf-16be': 'UTF-16 BE', 'not-utf-8': 'Not UTF-8' }
const CHARSET_TITLE: Record<string, string> = {
  'utf-8-bom': 'UTF-8 that starts with a byte-order mark (EF BB BF). Some Windows programs write one, and other programs show it as a stray character.',
  'utf-16le': 'UTF-16, two bytes to a character: git compares it as binary, unless the working-tree-encoding attribute has it stored as UTF-8.',
  'utf-16be': 'UTF-16, two bytes to a character: git compares it as binary, unless the working-tree-encoding attribute has it stored as UTF-8.',
  'not-utf-8': 'Bytes UTF-8 can’t read, such as a file saved in Windows-1252: shown as Windows-1252, a character for each byte.',
}

/** The two versions in words, for a mode of the diff: what's compared with what. */
function sides(mode: string): [string, string] {
  switch (mode) {
    case 'unstaged':
      return ['as git checks it out', 'in the file']
    case 'staged':
      return ['in the last commit', 'staged']
    default:
      return ['before', 'after']
  }
}

const present = (s: Side, key: 'eol' | 'charset') => (s.exists ? (s[key] ?? '') : '')

/** The line endings, when they're worth a word: the two versions' differ, or a version's are a
 * mix. A file only added or deleted says so only for a mix. */
export function endingsChip(c: Form, mode: string): Chip | null {
  if (c.kind !== 'text') return null
  const [o, n] = [present(c.old, 'eol'), present(c.new, 'eol')]
  if (o && n && o !== n) {
    const [before, after] = sides(mode)
    return { label: `${EOL[o]} → ${EOL[n]}`, title: `The lines end in ${eolSaid(o)} ${before}, and in ${eolSaid(n)} ${after}.` }
  }
  if (o === 'mixed' || n === 'mixed') return { label: 'Mixed line endings', title: 'Some lines end in CRLF and others in LF.' }
  return null
}

/** The encoding, when a version isn't plain UTF-8; both, when they differ. */
export function charsetChip(c: Form, mode: string): Chip | null {
  if (c.kind !== 'text' && c.kind !== 'binary') return null
  const [o, n] = [present(c.old, 'charset'), present(c.new, 'charset')]
  if (!o && !n) return null
  if (c.old.exists && c.new.exists && o !== n) {
    const [before, after] = sides(mode)
    const name = (x: string) => CHARSET[x] ?? 'UTF-8'
    return { label: `${name(o)} → ${name(n)}`, title: `${name(o)} ${before}, and ${name(n)} ${after}. ${CHARSET_TITLE[o || n]}` }
  }
  const one = o || n
  return { label: CHARSET[one], title: CHARSET_TITLE[one] }
}

/** The line that stands in for a diff of every line, when only the line endings changed. */
export function onlyEndingsNote(c: Form): string {
  const [o, n] = [c.old.eol ?? '', c.new.eol ?? '']
  return o && n && o !== n ? `Only the line endings changed: ${eolSaid(o)} to ${eolSaid(n)}.` : 'Only the line endings changed.'
}

/** What that means for the lines, under it. */
export function onlyEndingsDetail(c: Form): string {
  if (c.storedEndings) return 'That’s in what git stores. Checked out, both versions read the same, so there are no lines to show.'
  return 'The text is the same. A diff would show each line whose ending changed as removed and added again.'
}
