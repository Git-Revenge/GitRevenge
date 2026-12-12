import { describe, expect, it } from 'vitest'
import { bandPath, inStop, mapLine, marksByLine, moveNote, moveTone, movesByLine, opsFromBlocks, renameTone, stops, viewOps, type Block, type Move, type Result, type Stop } from './blocks'
import { withFound, withMarks } from './highlight'
import { applyChanges, diffLines, splitLines } from './lineDiff'

const block = (oldStart: number, oldEnd: number, newStart: number, newEnd: number, extra: Partial<Block> = {}): Block =>
  ({ oldStart, oldEnd, newStart, newEnd, ...extra }) as Block
const result = (blocks: Block[], moves: Move[] = []) => ({ blocks, moves, algorithm: 'myers', added: 0, removed: 0 }) as unknown as Result & { blocks: Block[]; moves: Move[] }

describe('opsFromBlocks', () => {
  it('makes the ops diffLines makes, so staging rebuilds the same file', () => {
    const a = splitLines('a\nb\nc\nd\n')
    const b = splitLines('a\nx\nc\nd\ne\n')
    const ops = opsFromBlocks([block(1, 2, 1, 2), block(4, 4, 4, 5)], a.length, b.length)
    expect(ops).toEqual(diffLines(a, b))
    expect(applyChanges(ops, a, b, () => true)).toBe(b.join(''))
    expect(applyChanges(ops, a, b, () => false)).toBe(a.join(''))
  })

  it('handles empty sides', () => {
    expect(opsFromBlocks([block(0, 0, 0, 2)], 0, 2).map((o) => o.kind)).toEqual(['add', 'add'])
    expect(opsFromBlocks([block(0, 1, 0, 0)], 1, 0).map((o) => o.kind)).toEqual(['del'])
    expect(opsFromBlocks([], 0, 0)).toEqual([])
  })

  it('refuses blocks that disagree with the text', () => {
    expect(() => opsFromBlocks([block(0, 1, 0, 1)], 1, 3)).toThrow()
  })
})

describe('marks and moves', () => {
  it('groups marked words by line', () => {
    const m = marksByLine([block(0, 1, 0, 1, { old: [{ line: 0, from: 1, to: 3 }], new: [{ line: 0, from: 1, to: 4 }, { line: 0, from: 6, to: 7 }] } as Partial<Block>)])
    expect(m.old.get(0)).toEqual([[1, 3]])
    expect(m.new.get(0)).toEqual([
      [1, 4],
      [6, 7],
    ])
  })

  it('says where a move went and came from', () => {
    const mv = { oldStart: 23, oldEnd: 27, newStart: 10, newEnd: 14, reindented: false }
    expect(moveNote(mv, 'old')).toBe('moved to line 11')
    expect(moveNote(mv, 'new')).toBe('moved from line 24, unchanged')
    expect(moveNote({ ...mv, reindented: true }, 'new')).toBe('moved from line 24, indented differently')
  })
})

describe('stops', () => {
  it('steps through blocks and moves in reading order, a moved-only block once', () => {
    // Lines 5-6 moved to 0-1; line 2 changed.
    const r = result([block(0, 0, 0, 2), block(2, 3, 4, 5), block(5, 7, 7, 7)], [{ oldStart: 5, oldEnd: 7, newStart: 0, newEnd: 2, reindented: false }])
    expect(stops(r).map((s) => s.kind)).toEqual(['move', 'change'])
  })

  it('keeps a block that only partly moved, without its moved lines', () => {
    const r = result([block(0, 3, 0, 0)], [{ oldStart: 0, oldEnd: 2, newStart: 5, newEnd: 7, reindented: false }])
    expect(stops(r).map((s) => [s.kind, s.oldStart, s.oldEnd])).toEqual([
      ['del', 2, 3],
      ['move', 0, 2],
    ])
  })
})

describe('mapLine', () => {
  const blocks = [block(2, 3, 2, 5), block(10, 12, 12, 12)]
  it('runs the sides in step between blocks', () => {
    expect(mapLine(blocks, 1, 'old')).toBe(1)
    expect(mapLine(blocks, 5, 'old')).toBe(7)
    expect(mapLine(blocks, 7, 'new')).toBe(5)
  })
  it('spreads a block over the other side', () => {
    expect(mapLine(blocks, 2.5, 'old')).toBe(3.5)
    expect(mapLine(blocks, 3.5, 'new')).toBeCloseTo(2.5)
  })
  it('puts a removal at the point it was taken from', () => {
    expect(mapLine(blocks, 10.5, 'old')).toBe(12)
    expect(mapLine(blocks, 12, 'old')).toBe(12)
    expect(mapLine(blocks, 12, 'new')).toBe(12)
  })
})

describe('bandPath', () => {
  it('curves from the old lines to the new and back', () => {
    expect(bandPath(0, 21, 42, 84, 74)).toBe('M0 0 C37 0 37 42 74 42 L74 84 C37 84 37 21 0 21 Z')
  })
})

describe('withFound', () => {
  it('flags what a search found, keeping what each piece was', () => {
    const tokens = [
      { text: '// Wind in ', cls: 'tok-comment' },
      { text: 'km/h', cls: 'tok-comment', changed: true },
      { text: ', temperature', cls: 'tok-comment' },
    ]
    expect(withFound(tokens, [{ from: 11, to: 15 }])).toEqual([
      { text: '// Wind in ', cls: 'tok-comment' },
      { text: 'km/h', cls: 'tok-comment', changed: true, found: true },
      { text: ', temperature', cls: 'tok-comment' },
    ])
  })

  it('splits across token edges, and leaves a line with nothing found alone', () => {
    expect(withFound([{ text: 'xkm', cls: 'a' }, { text: '/hy', cls: 'b' }], [{ from: 1, to: 5 }])).toEqual([
      { text: 'x', cls: 'a' },
      { text: 'km', cls: 'a', found: true },
      { text: '/h', cls: 'b', found: true },
      { text: 'y', cls: 'b' },
    ])
    const tokens = [{ text: 'x', cls: '' }]
    expect(withFound(tokens, [])).toBe(tokens)
  })
})

describe('withMarks', () => {
  it('splits tokens at the marks and flags the changed pieces', () => {
    const tokens = [
      { text: 'func ', cls: 'tok-keyword' },
      { text: 'forecast(at)', cls: '' },
    ]
    expect(withMarks(tokens, [[14, 16]])).toEqual([
      { text: 'func ', cls: 'tok-keyword' },
      { text: 'forecast(', cls: '' },
      { text: 'at', cls: '', changed: true },
      { text: ')', cls: '' },
    ])
  })

  it('leaves unmarked lines alone', () => {
    const tokens = [{ text: 'x', cls: '' }]
    expect(withMarks(tokens, undefined)).toBe(tokens)
  })

  it('marks across token edges', () => {
    expect(withMarks([{ text: 'ab', cls: 'a' }, { text: 'cd', cls: 'b' }], [[1, 3]])).toEqual([
      { text: 'a', cls: 'a' },
      { text: 'b', cls: 'a', changed: true },
      { text: 'c', cls: 'b', changed: true },
      { text: 'd', cls: 'b' },
    ])
  })
})

describe('moves and renames in full (#947)', () => {
  const mv = { oldStart: 23, oldEnd: 27, newStart: 10, newEnd: 14, reindented: false }
  it('says a move changed on the way, or what it moved into', () => {
    expect(moveNote({ ...mv, changed: true }, 'old')).toBe('moved to line 11, and changed')
    expect(moveNote({ ...mv, changed: true }, 'new')).toBe('moved from line 24, changed')
    expect(moveNote({ ...mv, into: 'if statement' }, 'new')).toBe('moved into an if statement')
    expect(moveNote({ ...mv, into: 'for statement' }, 'old')).toBe('moved into a for statement at line 11')
  })

  it('says code wrapped in new structure changed too, when it did (#971)', () => {
    expect(moveNote({ ...mv, into: 'try statement', changed: true }, 'new')).toBe('moved into a try statement, changed')
    expect(moveNote({ ...mv, into: 'try statement', changed: true }, 'old')).toBe('moved into a try statement at line 11, and changed')
  })

  it('cycles four colours for moves from teal, and for renames from ochre', () => {
    expect([0, 1, 2, 3, 4].map(moveTone)).toEqual([0, 1, 2, 3, 0])
    expect([1, 2, 3, 4, 5].map(renameTone)).toEqual([3, 0, 1, 2, 3])
  })

  it('carries a rename by its number, and a moved token by its kind', () => {
    const b = { ...block(0, 1, 0, 1), old: [{ line: 0, from: 0, to: 3, kind: 'rename', rename: 2 }], new: [{ line: 0, from: 4, to: 5, kind: 'move' }] } as unknown as Block
    const m = marksByLine([b])
    expect(m.old.get(0)).toEqual([[0, 3, 'rename', 2]])
    expect(m.new.get(0)).toEqual([[4, 5, 'move']])
  })
})

// The split view stages a stop: a block's lines that didn't move, or a move's own (#1233).
describe('inStop', () => {
  // Old lines 2-4 become new 2-3, and old 2-3 moved to new 7-8, inside the second block.
  const r = result([block(2, 5, 2, 4), block(7, 7, 6, 9)], [{ oldStart: 2, oldEnd: 4, newStart: 7, newEnd: 9 } as Move])
  const ops = viewOps(r.blocks, 10, 12)
  const moved = movesByLine(r.moves)
  const name = (i: number) => (ops[i].kind === 'del' ? `-${ops[i].oldIndex}` : `+${ops[i].newIndex}`)
  const linesOf = (s: Stop) => ops.flatMap((op, i) => (inStop(op, s, moved) ? [name(i)] : []))

  it('gives a block its lines that didn’t move, and a move its own on both sides', () => {
    const all = stops(r)
    expect(all.map((s) => s.kind)).toEqual(['change', 'add', 'move'])
    expect(linesOf(all[0])).toEqual(['-4', '+2', '+3'])
    expect(linesOf(all[1])).toEqual(['+6'])
    expect(linesOf(all[2])).toEqual(['-2', '-3', '+7', '+8'])
  })

  it('gives every changed line to one stop, and no unchanged line to any', () => {
    const given = stops(r).flatMap(linesOf).sort()
    const changed = ops.flatMap((op, i) => (op.kind === 'eq' ? [] : [name(i)])).sort()
    expect(given).toEqual(changed)
  })
})
