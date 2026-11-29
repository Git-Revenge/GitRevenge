import { go } from '@codemirror/lang-go'
import { javascript } from '@codemirror/lang-javascript'
import { python } from '@codemirror/lang-python'
import { describe, expect, it } from 'vitest'
import { highlightLines } from './diff/highlight'

// #1129: the roles our highlighter gives, where lezer's classHighlighter gave a function call, a
// definition and a plain variable the same class, and none to operators or punctuation.

/** The class of each non-blank piece of the first line, as "text:class". */
function roles(text: string, lang: Parameters<typeof highlightLines>[1]): string[] {
  return highlightLines(text, lang)[0]
    .filter((t) => t.text.trim())
    .map((t) => `${t.text.trim()}:${t.cls}`)
}

describe('code roles', () => {
  it('tells a function from a variable and a property in TypeScript', () => {
    expect(roles('const fresh = rows.filter((r) => r.wind >= limit)', javascript({ typescript: true }))).toEqual([
      'const:tok-keyword',
      'fresh:tok-variable',
      '=:tok-operator',
      'rows:tok-variable',
      '.:tok-punctuation',
      'filter:tok-function',
      '(:tok-punctuation',
      '(:tok-punctuation',
      'r:tok-variable',
      '):tok-punctuation',
      '=>:tok-punctuation',
      'r:tok-variable',
      '.:tok-punctuation',
      'wind:tok-property',
      '>=:tok-operator',
      'limit:tok-variable',
      '):tok-punctuation',
    ])
  })

  it('names a function where it is defined, and gives types, constants and template strings theirs', () => {
    const got = roles('function since(hours: number): string { return null ?? `${hours}h` }', javascript({ typescript: true }))
    expect(got).toEqual(expect.arrayContaining(['function:tok-keyword', 'since:tok-function', 'number:tok-type', 'null:tok-constant', '`:tok-string', '${:tok-punctuation', 'h`:tok-string']))
  })

  it('marks escapes in a string apart from the string', () => {
    expect(roles('const s = "a\\tb"', javascript())).toEqual(['const:tok-keyword', 's:tok-variable', '=:tok-operator', '"a:tok-string', '\\t:tok-escape', 'b":tok-string'])
  })

  it('works the same in Go and Python', () => {
    // Go's grammar names a method in a call as a field, so g.Save is a property there.
    expect(roles('func Reset(g *Gauge) error { return g.Save(0) }', go())).toEqual(expect.arrayContaining(['func:tok-keyword', 'Reset:tok-function', 'Gauge:tok-type', 'error:tok-type', '.:tok-punctuation', '0:tok-number']))
    expect(roles('def reset(gauge): return gauge.offset + True  # why', python())).toEqual(expect.arrayContaining(['def:tok-keyword', 'reset:tok-function', '.:tok-punctuation', 'offset:tok-property', '+:tok-operator', 'True:tok-constant', '# why:tok-comment']))
  })
})
