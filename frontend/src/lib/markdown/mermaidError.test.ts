import { describe, expect, it } from 'vitest'
import { mermaidProblem } from './mermaidError'

/** An error shaped like Mermaid's: a code frame for a message, and the summary beside it. */
function mermaidError(fields: { code: string; shortMessage: string; line: number; message: string }): Error {
  return Object.assign(new Error(fields.message), { code: fields.code, shortMessage: fields.shortMessage, line: fields.line })
}

describe('mermaidProblem', () => {
  it('gives a syntax error as its summary and its line, not the code frame', () => {
    const e = mermaidError({
      code: 'SYNTAX',
      shortMessage: 'Unclosed node label: the `[` has no closing `]`. Add `]` to close it.',
      line: 2,
      message: 'Error at line 2, column 6: Unclosed node label: the `[` has no closing `]`. Add `]` to close it.\n2 |     A[unclosed --> B\n  |      ^\nExpected: label text, `]`',
    })
    expect(mermaidProblem(e)).toBe('Unclosed node label: the `[` has no closing `]`. Add `]` to close it. (line 2)')
  })

  it("names no line for an error that isn't about one", () => {
    const e = mermaidError({ code: 'UNSUPPORTED_DIAGRAM', shortMessage: 'No diagram type detected matching given configuration for text: hello', line: 1, message: 'No diagram type detected matching given configuration for text: hello' })
    expect(mermaidProblem(e)).toBe('No diagram type detected matching given configuration for text: hello')
  })

  it('puts a summary of several lines on one', () => {
    const e = mermaidError({ code: 'SYNTAX', shortMessage: 'Expected a participant id,\n  got a line break.', line: 3, message: 'Error at line 3' })
    expect(mermaidProblem(e)).toBe('Expected a participant id, got a line break. (line 3)')
  })

  it('gives any other error as it is', () => {
    expect(mermaidProblem(new Error('Failed to fetch dynamically imported module'))).toBe('Failed to fetch dynamically imported module')
    expect(mermaidProblem(Object.assign(new Error('the whole message'), { shortMessage: '  ' }))).toBe('the whole message')
    expect(mermaidProblem('a string')).toBe('a string')
  })
})
