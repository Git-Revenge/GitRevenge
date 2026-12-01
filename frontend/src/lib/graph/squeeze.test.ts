import { describe, expect, it } from 'vitest'
import { METRICS } from './draw'
import { RAIL_GAP, squeezeLanes } from './squeeze'

const m = METRICS.compact
const at = (n: number) => m.pad + n * m.laneW + m.laneW / 2
const keep = (lane: number, kind?: string) => ({ from: lane, to: lane, color: lane, kind })

// #1203: idle lanes pushed the active ones right.
describe('squeezing idle lanes into a rail', () => {
  // Five lanes wide. Commits on lanes 0 and 3; lanes 1, 2 and 4 only pass through.
  const rows = [
    { col: 0, width: 5, up: [keep(0)], down: [keep(0)], pass: [1, 2, 1, 2, 4, 1, 4] },
    { col: 3, width: 5, up: [keep(3)], down: [keep(3)], pass: [0, 3, 0, 1, 2, 4, 1, 4] },
  ]

  it('keeps busy lanes in order at the usual spacing, and packs the idle ones at the edge', () => {
    const s = squeezeLanes(rows, m)!
    expect(s.idle).toBe(3)
    expect(s.lanes).toBe(5)
    expect(s.x.get(0)).toBe(at(0))
    expect(s.x.get(3)).toBe(at(1))
    expect([s.x.get(1), s.x.get(2), s.x.get(4)]).toEqual([at(2), at(2) + RAIL_GAP, at(2) + 2 * RAIL_GAP])
    expect(s.width).toBe(at(2) + 2 * RAIL_GAP + m.laneW / 2 + m.pad)
    // Narrower than the five lanes it had.
    expect(s.width).toBeLessThan(m.pad * 2 + 5 * m.laneW)
  })

  it('keeps a lane busy that a line turns into or out of', () => {
    const merged = [rows[0], { ...rows[1], down: [keep(3), { from: 3, to: 1, color: 3 }] }]
    const s = squeezeLanes(merged, m)!
    expect(s.x.get(1)).toBe(at(1))
    expect(s.x.get(3)).toBe(at(2))
    expect(s.idle).toBe(2)
  })

  it('keeps Trunk lanes and the lanes asked for where they are', () => {
    const trunk = [{ ...rows[1], pass: [0, 1, 7, 1, 2, 1, 2, 4, 1, 4], passKind: ['trunk', '', ''] }]
    const s = squeezeLanes(trunk, m, [2])!
    expect(s.x.get(0)).toBe(at(0))
    expect(s.x.get(2)).toBe(at(1))
    expect(s.x.get(3)).toBe(at(2))
    expect(s.idle).toBe(2)
  })

  it('leaves every lane where it was when none is idle', () => {
    const both = [
      { col: 0, width: 2, up: [keep(0), keep(1)], down: [keep(0), keep(1)] },
      { col: 1, width: 2, up: [keep(0), keep(1)], down: [keep(0), keep(1)] },
    ]
    const s = squeezeLanes(both, m)!
    expect(s.idle).toBe(0)
    expect([s.x.get(0), s.x.get(1)]).toEqual([at(0), at(1)])
    expect(s.width).toBe(m.pad * 2 + 2 * m.laneW)
    expect(squeezeLanes([undefined], m)).toBeNull()
  })
})
