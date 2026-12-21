/**
 * What to say when Mermaid can't draw a diagram, in one line.
 *
 * Mermaid's own message for a mistake in the diagram is a code frame of several lines, which a
 * paragraph runs together. Its error also carries the one-line summary and the line the
 * mistake is on, and the diagram's source is shown under the message, so that's what's given.
 * Anything else that went wrong, such as Mermaid itself failing to load, says what it says.
 */
export function mermaidProblem(e: unknown): string {
  if (!(e instanceof Error)) return String(e)
  const { shortMessage, code, line } = e as Error & { shortMessage?: unknown; code?: unknown; line?: unknown }
  if (typeof shortMessage !== 'string' || !shortMessage.trim()) return e.message
  const summary = shortMessage.replace(/\s+/g, ' ').trim()
  // Only a syntax error is about a line; the others give line 1 for want of one.
  return code === 'SYNTAX' && typeof line === 'number' && line > 0 ? `${summary} (line ${line})` : summary
}
