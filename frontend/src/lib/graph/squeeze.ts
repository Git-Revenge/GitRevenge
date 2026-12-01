// Idle lanes squeeze into a rail (#1203). A branch holds its column until the commit it forked
// from arrives, often hundreds of rows down, so on a busy history lanes with nothing to show
// pushed the active ones right. Lanes with no commit near the screen, and no line turning into
// or out of them, only run straight through it, so they can move to the right edge of the graph,
// packed tight, without a line crossing another. They widen again as a commit of theirs nears.
import type { Metrics } from './draw'
import { eachPass } from './pass'
import type { Row } from './rowCache'

/** How far apart idle lanes run in the rail. */
export const RAIL_GAP = 4

export interface Squeeze {
  /** Where each lane's line runs, in px from the graph column's left edge. */
  x: Map<number, number>
  /** How many lanes there are: every lane from 0 to this has a place. */
  lanes: number
  /** How many of them are in the rail. */
  idle: number
  /** How wide the graph column has to be. */
  width: number
}

/**
 * Places the lanes of these rows, the ones on screen and a margin either side: busy lanes in
 * their order at the usual spacing, then the idle ones in the rail. A lane is busy when a
 * commit sits on it, a line turns into or out of it, it's a Trunk lane (the spine stays at the
 * left), or it's in `keep`. With no lane idle, every lane is where it always was. Null when
 * there are no rows.
 */
export function squeezeLanes(rows: readonly (Pick<Row, 'col' | 'up' | 'down' | 'width' | 'kind' | 'pass' | 'passKind'> | undefined)[], m: Metrics, keep: readonly number[] = []): Squeeze | null {
  let lanes = 0
  const busy = new Set<number>()
  for (const row of rows) {
    if (!row) continue
    lanes = Math.max(lanes, row.width, row.col + 1)
    busy.add(row.col)
    for (const s of [...row.up, ...row.down]) {
      if (s.from !== s.to) busy.add(s.from).add(s.to)
      else if (s.kind === 'trunk') busy.add(s.from)
    }
    eachPass(row, 0, Infinity, (c, _color, kind) => {
      if (kind === 'trunk') busy.add(c)
    })
  }
  for (const k of keep) if (k >= 0 && k < lanes) busy.add(k)
  if (!lanes) return null
  const idle = lanes - [...busy].filter((c) => c < lanes).length
  const x = new Map<number, number>()
  let n = 0
  for (let c = 0; c < lanes; c++) if (busy.has(c)) x.set(c, m.pad + n++ * m.laneW + m.laneW / 2)
  // The rail starts a lane on from the last busy one.
  const rail = m.pad + n * m.laneW + m.laneW / 2
  let j = 0
  for (let c = 0; c < lanes; c++) if (!busy.has(c)) x.set(c, rail + j++ * RAIL_GAP)
  const width = idle ? rail + (idle - 1) * RAIL_GAP + m.laneW / 2 + m.pad : m.pad * 2 + n * m.laneW
  return { x, lanes, idle, width }
}
