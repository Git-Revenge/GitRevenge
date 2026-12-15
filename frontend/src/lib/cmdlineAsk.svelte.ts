/** What the command line asked of a repository's view (#1329), once its tab is open:
 * `gitrevenge log <file>`, `blame <file>:<line>`, `show <commit>` and `apply <patch>…`. The
 * view takes its own when it's on screen, so asks made before it mounts wait for it, and each
 * is taken once: switching back to the tab doesn't do it again. */
export type CmdlineAsk =
  | { path: string; kind: 'log'; file: string }
  | { path: string; kind: 'blame'; file: string; line: number }
  | { path: string; kind: 'show'; commit: string }
  | { path: string; kind: 'apply'; files: string[] }

class CmdlineAsks {
  asks = $state<CmdlineAsk[]>([])

  add(ask: CmdlineAsk) {
    this.asks.push(ask)
  }

  /** Takes the asks for the repository at path, in the order they came. */
  take(path: string): CmdlineAsk[] {
    const mine = this.asks.filter((a) => a.path === path)
    if (mine.length) this.asks = this.asks.filter((a) => a.path !== path)
    return mine
  }
}

export const cmdlineAsks = new CmdlineAsks()
