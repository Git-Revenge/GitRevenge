import { describe, expect, it } from 'vitest'
import { ageBucket, along, authorInks, blameBackward, blameForward, blameForwardSkipped, changedLines, changeRows, churnText, fillBlame, loadWay, markHeight, saveWay, stepIndex, stepLabel, textLines, trackSteps, yearMarks, type Blamed } from './track'

const v = (id: string, author: string, time: number, added = 1, removed = 0, binary = false) => ({ id, author, time, subject: id, added, removed, binary, merge: false })
const at = (y: number, m: number) => Math.floor(new Date(y, m - 1, 15).getTime() / 1000)

describe('trackSteps', () => {
  it('lists the versions oldest first, and the work tree last when it has changes', () => {
    const versions = [v('a', 'Sam', at(2025, 3)), v('b', 'Ana', at(2026, 1))]
    expect(trackSteps({ versions, workTree: false }).map((s) => s.id)).toEqual(['a', 'b'])
    const steps = trackSteps({ versions, workTree: true })
    expect(steps.map((s) => s.id)).toEqual(['a', 'b', ''])
    expect(steps[2].subject).toBe('Not committed yet')
    expect(trackSteps({ versions, workTree: true, skipped: ['b'] }).map((s) => !!s.skipped)).toEqual([false, true, false])
  })
})

describe('stepLabel', () => {
  const steps = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  it('counts the versions, and says which is the newest', () => {
    expect(stepLabel(0, steps)).toBe('Version 1 of 3')
    expect(stepLabel(2, steps)).toBe('Version 3 of 3, the newest')
  })
  it('names the work tree, which isn’t a version', () => {
    const withTree = [...steps, { id: '' }]
    expect(stepLabel(2, withTree)).toBe('Version 3 of 3, the newest')
    expect(stepLabel(3, withTree)).toBe('Not committed yet')
  })
})

describe('marks and years', () => {
  it('makes a mark taller the more lines it changed, without a big change dwarfing the rest', () => {
    expect(markHeight({ added: 0, removed: 0, binary: false })).toBe(6)
    expect(markHeight({ added: 1, removed: 0, binary: false })).toBeLessThan(markHeight({ added: 5, removed: 2, binary: false }))
    expect(markHeight({ added: 10_000, removed: 0, binary: false })).toBe(26)
    expect(markHeight({ added: 0, removed: 0, binary: true })).toBe(6)
  })
  it('puts each year at its first step', () => {
    const steps = [v('a', 'S', at(2025, 3)), v('b', 'S', at(2025, 9)), v('c', 'S', at(2026, 1)), { ...v('', '', 0) }]
    expect(yearMarks(steps)).toEqual([
      { label: '2025', at: 0 },
      { label: '2026', at: 2 / 3 },
    ])
    expect(along(0, 1)).toBe(0)
  })
  it('gives each author a colour in the order they first appear', () => {
    expect([...authorInks([v('a', 'Sam', 1), v('b', 'Ana', 2), v('c', 'Sam', 3)])]).toEqual([
      ['Sam', 0],
      ['Ana', 1],
    ])
  })
})

describe('a step’s text', () => {
  it('says what it changed', () => {
    expect(churnText({ added: 5, removed: 2, binary: false }, false)).toBe('+5 −2')
    expect(churnText({ added: 31, removed: 0, binary: false }, true)).toBe('+31, the first')
    expect(churnText({ added: 0, removed: 0, binary: true }, false)).toBe('binary')
  })
  it('finds the lines a diff changed on its new side', () => {
    expect([...changedLines([{ newStart: 2, newEnd: 4 }, { newStart: 9, newEnd: 9 }])]).toEqual([2, 3])
  })
  it('splits a text into lines, without the empty one at the end', () => {
    expect(textLines('a\r\nb\n')).toEqual(['a', 'b'])
    expect(textLines('')).toEqual([])
  })
})

describe('blame worked out from a neighbour', () => {
  const bl = (commit: string, line: string): Blamed => ({ commit, author: commit.toUpperCase(), time: 1, summary: commit, line, origLine: 1 })
  // Version a: one two three. Version b changes two to TWO and adds four.
  const blameA = [bl('a', 'one'), bl('a', 'two'), bl('a', 'three')]
  const blocksB = [
    { oldStart: 1, oldEnd: 2, newStart: 1, newEnd: 2 },
    { oldStart: 3, oldEnd: 3, newStart: 3, newEnd: 4 },
  ]

  it('steps forward with no blame at all: the lines a version changed are its own', () => {
    const got = blameForward(blameA, blocksB, ['one', 'TWO', 'three', 'four'], { id: 'b', author: 'B', time: 2, subject: 'b' })
    expect(got?.map((l) => `${l.commit} ${l.line}`)).toEqual(['a one', 'b TWO', 'a three', 'b four'])
  })

  it('steps back, leaving only the lines the next version changed to blame', () => {
    const blameB = [bl('a', 'one'), bl('b', 'TWO'), bl('a', 'three'), bl('b', 'four')]
    const back = blameBackward(blameB, blocksB, 3)
    expect(back?.ranges).toEqual([{ from: 2, to: 2 }])
    expect(back?.known.map((l) => l?.line ?? null)).toEqual(['one', null, 'three'])
    expect(fillBlame(back!.known, [bl('z', 'two')])?.map((l) => `${l.commit} ${l.line}`)).toEqual(['a one', 'z two', 'a three'])
    // Too few or too many lines blamed: not to be trusted.
    expect(fillBlame(back!.known, [])).toBeNull()
    expect(fillBlame(back!.known, [bl('z', 'two'), bl('z', 'extra')])).toBeNull()
  })

  it('steps forward onto a version blame skips, leaving the lines it changed to blame', () => {
    const got = blameForwardSkipped(blameA, blocksB, 4)
    expect(got?.ranges).toEqual([
      { from: 2, to: 2 },
      { from: 4, to: 4 },
    ])
    expect(got?.known.map((l) => l?.line ?? null)).toEqual(['one', null, 'three', null])
    expect(blameForwardSkipped(blameA.slice(0, 2), blocksB, 4)).toBeNull()
  })

  it('gives up when the blame and the change don’t line up', () => {
    expect(blameForward(blameA.slice(0, 2), blocksB, ['one', 'TWO', 'three', 'four'], { id: 'b', author: 'B', time: 2, subject: 'b' })).toBeNull()
    expect(blameBackward([bl('a', 'one')], blocksB, 3)).toBeNull()
  })
})

describe('three ways to read a version', () => {
  it('puts the lines a version took out back where they were, between what it kept and added', () => {
    const rows = changeRows(['one', 'two', 'three'], ['one', 'TWO', 'three', 'four'], [
      { oldStart: 1, oldEnd: 2, newStart: 1, newEnd: 2 },
      { oldStart: 3, oldEnd: 3, newStart: 3, newEnd: 4 },
    ])
    expect(rows.map((r) => `${r.kind} ${r.num} ${r.text}`)).toEqual(['same 1 one', 'del 0 two', 'add 2 TWO', 'same 3 three', 'add 4 four'])
    expect(rows.map((r) => r.at)).toEqual([0, -1, 1, 2, 3])
  })

  it('washes a line by how many versions back it last changed', () => {
    expect([0, 1, 3, 4, 10, 11, -1, undefined].map(ageBucket)).toEqual(['now', 'recent', 'recent', 'while', 'while', 'old', 'old', 'old'])
    expect(stepIndex([{ id: 'a' }, { id: 'b' }, { id: '' }]).get('b')).toBe(1)
  })

  it('remembers the way for each repository, Who wrote it at first', () => {
    const kept = new Map<string, string>()
    const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) }
    expect(loadWay('/r', store)).toBe('who')
    saveWay('/r', 'age', store)
    expect(loadWay('/r', store)).toBe('age')
    expect(loadWay('/other', store)).toBe('who')
    const broken = { getItem: () => { throw new Error('no storage') }, setItem: () => { throw new Error('no storage') } }
    expect(loadWay('/r', broken)).toBe('who')
    expect(() => saveWay('/r', 'age', broken)).not.toThrow()
  })
})
