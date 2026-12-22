import { describe, expect, it } from 'vitest'
import { dismissProblem, freshProblems, inRepository, loadSkip, problemText, saveSkip, skipTitle } from './skips'

const memory = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}
const broken = {
  getItem: () => {
    throw new Error('no storage')
  },
  setItem: () => {
    throw new Error('no storage')
  },
}
const file = '.git-blame-ignore-revs'

describe('whether listed commits are skipped', () => {
  it('is on until turned off, for each repository', () => {
    const s = memory()
    expect(loadSkip('/a', s)).toBe(true)
    saveSkip('/a', false, s)
    expect(loadSkip('/a', s)).toBe(false)
    expect(loadSkip('/b', s)).toBe(true)
    saveSkip('/a', true, s)
    expect(loadSkip('/a', s)).toBe(true)
  })

  it('is on where nothing can be stored', () => {
    saveSkip('/a', false, broken)
    expect(loadSkip('/a', broken)).toBe(true)
  })
})

describe('problems with a list', () => {
  it('stay dismissed until they change', () => {
    const s = memory()
    const p = { file, kind: 'line', line: 3, text: '4be07c1' }
    expect(freshProblems([p], '/a', s)).toEqual([p])
    dismissProblem(p, [p], '/a', s)
    expect(freshProblems([p], '/a', s)).toEqual([])
    expect(freshProblems([p], '/b', s)).toEqual([p])
    const moved = { ...p, line: 4 }
    expect(freshProblems([moved], '/a', s)).toEqual([moved])
    // Dismissing the new one forgets the old one, which is news if it comes back.
    dismissProblem(moved, [moved], '/a', s)
    expect(freshProblems([p], '/a', s)).toEqual([p])
  })

  it('show where nothing can be stored', () => {
    const p = { file, kind: 'link' }
    dismissProblem(p, [p], '/a', broken)
    expect(freshProblems([p], '/a', broken)).toEqual([p])
  })

  it('say what is left out and what is not', () => {
    const p = { file, kind: 'line', line: 3, text: '4be07c1' }
    expect(problemText(p, 2)).toBe('Line 3 of .git-blame-ignore-revs isn’t a full commit ID, so it’s left out: 4be07c1. The other 2 commits listed are skipped.')
    expect(problemText({ ...p, more: 1 }, 1)).toBe('Line 3 of .git-blame-ignore-revs isn’t a full commit ID, so it’s left out, and so is 1 more line like it: 4be07c1. The other commit listed is skipped.')
    expect(problemText({ ...p, more: 2 }, 0)).toContain('and so are 2 more lines like it: 4be07c1. No commit is skipped.')
    expect(problemText({ file: 'tools/skip.txt', setting: true, kind: 'missing' }, 0)).toBe('The setting blame.ignoreRevsFile names tools/skip.txt, which isn’t there. No commit from it is skipped.')
    expect(problemText({ file, kind: 'link' }, 0)).toContain('is a link')
    expect(problemText({ file, kind: 'large' }, 0)).toContain('too big')
    expect(problemText({ file, kind: 'unreadable' }, 0)).toContain('can’t be read')
  })

  it('offer to open only a file of the repository', () => {
    expect(inRepository({ file, kind: 'line' })).toBe(true)
    expect(inRepository({ file: 'tools/skip.txt', kind: 'line' })).toBe(true)
    for (const outside of ['C:/skip.txt', '/etc/skip', '../skip.txt', 'a/../../skip', '\\\\there\\skip']) expect(inRepository({ file: outside, kind: 'line' })).toBe(false)
    expect(inRepository({ file, kind: 'link' })).toBe(false)
  })
})

it('the switch says how many commits, and from where', () => {
  expect(skipTitle({ commits: 1, files: [file] }, true)).toBe('Skipping the 1 commit listed in .git-blame-ignore-revs')
  expect(skipTitle({ commits: 1200, files: [file, 'skip.txt'] }, false)).toBe('Skip the 1,200 commits listed in .git-blame-ignore-revs and skip.txt')
})
