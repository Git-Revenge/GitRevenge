import type { RowHelp } from './help'

/** A graph row as returned by the backend (graph.Row in Go). */
export interface Seg {
  from: number
  to: number
  color: number
  /** The branch kind of the lane this line belongs to (ADR 0009), if any. */
  kind?: string
}

export interface Row {
  index: number
  col: number
  color: number
  up: Seg[]
  down: Seg[]
  /** The lanes that run straight through the row, packed, with a kind for each run of them:
   * read them with eachPass. They aren't in up or down. */
  pass?: number[]
  passKind?: string[]
  width: number
  /** The branch kind of the lane the commit sits on, if any. */
  kind?: string
  /** A smart filter that highlights keeps this commit: it keeps its ink while the rest fade. */
  match?: boolean
  /** The commit's values for the trailer keys pinned to rows, if it has any. */
  chips?: RowChip[]
  /** The AI tools the commit says helped write it, if it says any (#1366). */
  help?: RowHelp[]
  /** A shallow clone's edge commit: its parents weren't fetched (#1006). */
  edge?: boolean
  /** A back-merge or a pull: drawn as a small ring, with no line across the graph to what it
   * took in (#1202). Its parents are all still there. */
  sync?: boolean
  id: string
  parents: number
  author: string
  authorTime: number
  subject: string
}

/** A branch, tag or stash (git.Ref in Go). */
export interface Ref {
  name: string
  short: string
  kind: 'local' | 'remote' | 'tag' | 'stash'
  commit: string
  head: boolean
  upstream: string
  ahead: number
  behind: number
  gone: boolean
  /** A branch the graph is focused on. */
  focused?: boolean
  /** The folder of the other worktree this branch is checked out in. */
  worktree?: string
  /** A branch the repository's hide patterns match. */
  hidden?: boolean
  /** The branch's kind (ADR 0009), or empty for an ordinary branch. */
  branchKind?: string
  /** The folder that gave the branch its kind ("feature/"), which a label with the kind's icon
   * leaves out (#1205). */
  kindPrefix?: string
  /** The local branch this one is stacked on; depth is its place in the stack (1 at the
   * bottom) and size the stack's height. */
  stackParent?: string
  stackDepth?: number
  stackSize?: number
  /** The parent was merged and deleted upstream: this branch needs restacking. */
  stackParentMerged?: boolean
  subject?: string
  /** When the ref last changed, in Unix seconds; missing for stashes. */
  updated?: number
  /** The remote this branch alone pushes to (branch.<name>.pushRemote), when it sets one. */
  pushRemote?: string
  /** In a timeline focused on a path, a branch whose tip changed nothing there is labelled on
   * the newest commit in its history that did: its tip is this many commits later (#1061). */
  later?: number
}

/** A pinned trailer key's value on a commit (trailerindex.Chip in Go): what a pick is made of,
 * and how to show it. */
export interface RowChip {
  key: string
  keyLabel: string
  value: string
  label: string
  kind: string
}

export interface Page {
  rows: Row[]
  refs: Record<string, Ref[]>
  /** The chips of the commits in rows that have any, by commit. */
  chips?: Record<string, RowChip[]>
  /** The tools the commits in rows say helped, by commit, for those that say any. */
  help?: Record<string, RowHelp[]>
  total: number
  loading: boolean
  /** The reader stopped ahead of the viewport; asking for later rows resumes it. */
  paused: boolean
  /** About how many rows the whole history has, or 0 until known. */
  estimate: number
}

/** The payload of the "graph:progress" event (app.GraphProgress in Go). */
export interface GraphProgress {
  path: string
  rows: number
  done: boolean
  paused: boolean
  estimate: number
  /** A reloaded graph replaced the displayed one; cached rows are stale. */
  reset: boolean
  /** Rows already read were laid out again, as a back-merge got its line back (#1225): the
   * same commits, whose lanes may have moved. */
  relaid?: boolean
  refsReady: boolean
  /** News beside a load under a path focus (labels, the whole history's count, a rename):
   * read those again, and leave the rest as it was. */
  late?: boolean
  error: string
}

export const CHUNK = 200

/** How many chunks are kept: 50,000 rows, far more than a view shows, so rows scrolled past
 * are still there when the view goes back to them. Without a limit, a long scroll through a
 * big history keeps every row it passed, and the backend already has them all. */
export const MAX_CHUNKS = 250

/**
 * Caches graph rows in fixed-size chunks fetched on demand. A chunk that came back short
 * (the graph was still loading) is refetched once more rows exist. Past MAX_CHUNKS, the
 * chunks furthest from the rows last asked for are dropped, and fetched again if they're
 * wanted.
 */
export class RowCache {
  private chunks = new Map<number, Row[]>()
  private labels = new Map<string, Ref[]>()
  private inflight = new Map<number, Promise<void>>()
  private generation = 0
  /** Goes up whenever what's cached changes, so anything worked out from rows can be redone. */
  version = 0
  total = 0
  loading = true
  paused = false
  estimate = 0

  /** Whether the last fetch failed, so only a change is reported. */
  private failing = false
  /** The chunk in the middle of the rows last asked for, which the cache keeps what's near. */
  private near = 0

  constructor(
    private fetchPage: (start: number, count: number) => Promise<Page>,
    private onUpdate: () => void,
    /** A fetch failed, or null once one succeeds again. */
    private onError?: (error: unknown) => void,
  ) {}

  /** Goes up each time everything cached is dropped: what was worked out from the old graph
   * (which branch a lane is, say) no longer holds. */
  get epoch(): number {
    return this.generation
  }

  get(i: number): Row | undefined {
    return this.chunks.get(Math.floor(i / CHUNK))?.[i % CHUNK]
  }

  /** Refs pointing at the commit, as of when its row was fetched. */
  refsFor(id: string): Ref[] {
    return this.labels.get(id) ?? []
  }

  /** Ensures rows [start, end) are loaded or loading. */
  ensure(start: number, end: number) {
    const first = Math.max(0, Math.floor(start / CHUNK))
    const last = Math.floor(Math.max(start, end - 1) / CHUNK)
    this.near = (first + last) >> 1
    for (let c = first; c <= last; c++) {
      const have = this.chunks.get(c)
      const complete = have && (have.length === CHUNK || (!this.loading && c * CHUNK + have.length >= this.total))
      if (!complete && !this.inflight.has(c)) this.load(c)
    }
  }

  /** Records a new total from a progress event; short chunks will be refetched. */
  setTotal(total: number, loading: boolean, paused = false, estimate = 0) {
    this.total = total
    this.loading = loading
    this.paused = paused
    if (estimate) this.estimate = estimate
  }

  /** Drops everything, e.g. after the backend swapped in a reloaded graph. */
  invalidate() {
    this.chunks.clear()
    this.labels.clear()
    this.inflight.clear()
    this.generation++
    this.version++
  }

  private load(c: number) {
    const gen = this.generation
    const p = this.fetchPage(c * CHUNK, CHUNK)
      .then((page) => {
        if (gen !== this.generation) return
        this.chunks.set(c, page.rows)
        this.trim()
        this.version++
        for (const [id, refs] of Object.entries(page.refs ?? {})) this.labels.set(id, refs)
        this.total = page.total
        this.loading = page.loading
        this.paused = page.paused
        if (page.estimate) this.estimate = page.estimate
        if (this.failing) {
          this.failing = false
          this.onError?.(null)
        }
        this.onUpdate()
      })
      .catch((e: unknown) => {
        // Leave the chunk missing; the next ensure() retries. This doesn't call onUpdate, because
        // a repaint would call ensure() again and retry at the frame rate.
        this.failing = true
        this.onError?.(e)
      })
      .finally(() => {
        if (this.inflight.get(c) === p) this.inflight.delete(c)
      })
    this.inflight.set(c, p)
  }

  /** Drops the chunks furthest from the rows last asked for, down to MAX_CHUNKS. */
  private trim() {
    if (this.chunks.size <= MAX_CHUNKS) return
    const furthestFirst = [...this.chunks.keys()].sort((a, b) => Math.abs(b - this.near) - Math.abs(a - this.near))
    for (const c of furthestFirst.slice(0, this.chunks.size - MAX_CHUNKS)) this.chunks.delete(c)
  }
}
