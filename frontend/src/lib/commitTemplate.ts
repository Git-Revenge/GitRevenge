import type * as git from '../../bindings/github.com/git-revenge/gitrevenge/internal/git/models.js'

/** A message's words, line by line: each line's spacing at the ends, and blank lines, left out. */
function words(s: string): string {
  return s
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n')
}

/**
 * Whether the box still holds the commit template's message, give or take spacing and blank
 * lines (#1237): committing it would say nothing the template didn't, which git refuses. A
 * template with no message, only notes, never is: an empty message is refused anyway. The app
 * refuses the commit too (CommitChanges); this says so before it's tried.
 */
export function untouched(template: git.CommitTemplate | null, summary: string, body: string): boolean {
  if (!template) return false
  const own = words(`${template.summary}\n${template.body}`)
  return own !== '' && words(`${summary}\n${body}`) === own
}
