// What a row's help mark says (#1366): the commit's own disclosure that an AI tool helped write
// it, read by the backend (internal/aihelp). The mark reads a disclosure, never a guess, so its
// words say that a row without it says nothing either way.

/** One tool a commit says helped (aihelp.Help in Go). */
export interface RowHelp {
  tool: string
  maker: string
  /** The tool as the commit names it, model and all: "Claude Opus 5.5". */
  name: string
  /** How the commit says so: 'trailer', 'author' (the tool is the author) or 'name' (the
   * author's name carries the tool's mark, as Aider's "(aider)"). */
  kind: string
  key: string
  value: string
}

/** What the commit panel's Help row ends with, whatever the commit says (#1367). */
export const HELP_PANEL_CAVEAT = 'This is what the commit says. It can’t show how much the tool did, and commits that don’t say may have had help too.'

/** Where in the commit a tool was read, for the commit panel: "Named in a Co-authored-by
 * trailer", "The author is the tool", "The author’s name ends in (aider)". */
export function helpSource(h: RowHelp): string {
  if (h.kind === 'author') return 'The author is the tool'
  if (h.kind === 'name') {
    const mark = /(\([^()]*\))\s*(?:<[^>]*>)?\s*$/.exec(h.value)?.[1]
    return mark ? `The author’s name ends in ${mark}` : 'The author’s name says so'
  }
  return `Named in ${/^[aeiou]/i.test(h.key) ? 'an' : 'a'} ${h.key} trailer`
}

/** Whether a trailer of the commit is one a tool was read from, for a wash on its value. */
export function helpTrailer(help: RowHelp[] | null | undefined, key: string, value: string): boolean {
  return !!help?.some((h) => h.kind === 'trailer' && h.key.toLowerCase() === key.toLowerCase() && h.value === value)
}

/** How much of someone's work says it had help, for the card about them (#1368): "On 2 of 3
 * commits. The rest don’t say either way." */
export function helpOn(said: number, of: number): string {
  const n = (k: number) => k.toLocaleString()
  if (said >= of) return of === 1 ? 'On their one commit.' : `On all ${n(of)} of their commits.`
  return `On ${n(said)} of ${n(of)} commits. The rest don’t say either way.`
}

/** What the People view says of the tools it leaves out (#1368), or "" for none. */
export function toolsLeftOut(tools: string[] | null | undefined): string {
  if (!tools?.length) return ''
  return tools.length === 1 ? `${tools[0]}, an AI tool, isn’t counted` : `${both(tools)}, AI tools, aren’t counted`
}

/** What the mark's hover text ends with, whatever the commit says. */
export const HELP_CAVEAT = 'Commits without this mark may have had help too; they just don’t say.'

/** "Claude", "Claude and Codex", "Claude, Codex and Cursor". */
function both(names: string[]): string {
  if (names.length < 2) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** The tools in what a commit says, each once, in the order it says them. */
function tools(help: RowHelp[]): string[] {
  return [...new Set(help.map((h) => h.tool))]
}

/** What the commit says, without the caveat: one sentence for the agents that made it, one for
 * the tools it says helped. */
function says(help: RowHelp[]): string[] {
  const out: string[] = []
  const made = help.filter((h) => h.kind === 'author')
  if (made.length) out.push(`Made by an agent: ${both(tools(made))}.`)
  const rest = help.filter((h) => h.kind !== 'author')
  if (rest.length) {
    const how = [...new Set(rest.map((h) => (h.kind === 'name' ? 'the author’s name' : h.key)))]
    out.push(`Says ${both(tools(rest))} helped (${how.join(', ')}).`)
  }
  return out
}

/** The mark's hover text: what the commit says, then that a row without the mark says nothing.
 * Empty for a commit that says nothing. */
export function helpTitle(help: RowHelp[] | null | undefined): string {
  if (!help?.length) return ''
  return [...says(help), HELP_CAVEAT].join(' ')
}

/** What a screen reader hears after the row's own words: ", says Claude helped", or "" for a
 * commit that says nothing. */
export function helpSpoken(help: RowHelp[] | null | undefined): string {
  if (!help?.length) return ''
  const made = help.filter((h) => h.kind === 'author')
  const rest = help.filter((h) => h.kind !== 'author')
  let out = ''
  if (made.length) out += `, made by an agent, ${both(tools(made))}`
  if (rest.length) out += `, says ${both(tools(rest))} helped`
  return out
}

/** What the note says the first time a repository shows a help mark (#1370). */
export const HELP_NOTE = 'This mark means the commit says a tool helped write it. Commits without it may have had help too; they just don’t say.'

/** Where the docs say what the mark means. */
export const HELP_DOCS = 'https://gitrevenge.com/docs/guide/graph#ai-help'

type NoteStore = Pick<Storage, 'getItem' | 'setItem'>
const noteKey = (path: string) => `gitrevenge.helpNote:${path}`

/** Whether a repository's help note is still to be shown: once, until it's answered. Storage
 * that can't be read shows it, which is no harm. */
export function helpNoteDue(path: string, store: NoteStore): boolean {
  try {
    return !store.getItem(noteKey(path))
  } catch {
    return true
  }
}

/** Remembers that a repository's help note was answered. */
export function answerHelpNote(path: string, store: NoteStore): void {
  try {
    store.setItem(noteKey(path), '1')
  } catch {
    // It's shown again next time.
  }
}

/** A tool's rule as Settings shows it (aihelp.Rule in Go). */
export interface HelpRuleText {
  tool: string
  maker?: string
  emails?: string[] | null
  names?: string[] | null
  keys?: string[] | null
  suffixes?: string[] | null
}

const list = (l?: string[] | null) => l ?? []
const quoted = (l: string[]) => l.map((p) => `“${p}”`).join(' or ')

/** What a rule matches, in a sentence: "Email *@anthropic.com; trailer key Amp-Thread-ID". */
export function matchesOf(r: HelpRuleText): string {
  const parts = [
    list(r.emails).length ? `Email ${quoted(list(r.emails))}` : '',
    list(r.names).length ? `Name ${quoted(list(r.names))}` : '',
    list(r.keys).length ? `Trailer key ${quoted(list(r.keys))}` : '',
    list(r.suffixes).length ? `Name ending in ${quoted(list(r.suffixes))}` : '',
  ].filter(Boolean)
  return parts.length ? parts.join('; ') : 'Nothing yet'
}

/** Whether a repository's own rule adds anything: a pattern or a maker. */
export function addsTo(r?: HelpRuleText | null): boolean {
  return !!r && (list(r.emails).length + list(r.names).length + list(r.keys).length + list(r.suffixes).length > 0 || !!r.maker)
}

/** A rule as the form holds it: each list as text with commas between. */
export interface RuleDraft {
  tool: string
  maker: string
  emails: string
  names: string
  keys: string
  suffixes: string
}

/** The form for a rule, or for a new one. */
export function ruleDraft(r: HelpRuleText | null): RuleDraft {
  const join = (l?: string[] | null) => list(l).join(', ')
  return { tool: r?.tool ?? '', maker: r?.maker ?? '', emails: join(r?.emails), names: join(r?.names), keys: join(r?.keys), suffixes: join(r?.suffixes) }
}

/** The rule a form says. A pattern can hold spaces ("Claude *"), so only commas part them. */
export function ruleFromDraft(d: RuleDraft): Required<HelpRuleText> {
  const split = (t: string) =>
    t
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)
  return { tool: d.tool.trim(), maker: d.maker.trim(), emails: split(d.emails), names: split(d.names), keys: split(d.keys), suffixes: split(d.suffixes) }
}
