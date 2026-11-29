import { expect, it } from 'vitest'
import { build } from '../../scripts/code-themes.mjs'
import sources from '../../scripts/code-themes.json'

// #1132: the other families' files are what scripts/code-themes.mjs makes from its sources, so a
// colour can be traced back to its author's. After changing either, run node scripts/code-themes.mjs.

const files = import.meta.glob(['../codeThemes.css', './codeFamilies.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

it('codeThemes.css and codeFamilies.ts are what the sources make', () => {
  const made = build(sources)
  expect(files['../codeThemes.css']).toBe(made.css)
  expect(files['./codeFamilies.ts']).toBe(made.ts)
})
