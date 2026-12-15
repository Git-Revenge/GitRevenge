import type * as app from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/models.js'
import { listen as listenFor } from './native'
import type { FoundLine } from './find/find'
import type { GraphProgress } from './graph/rowCache'
import type { ConflictInfo } from './insights/model'
import type { Prompt } from './promptOrigin'
import type { TrailerStatus } from './trailerProgress'

/** What a repository's watcher saw change (watch.Kind in Go). */
export type ChangeKind = 'head' | 'refs' | 'index' | 'state' | 'config' | 'worktree'

/**
 * The events the backend sends, by name, with what each carries. Events aren't bindings, so
 * Wails generates no types for them: this is the one place the frontend says what it expects,
 * and each is named after the Go type that's sent (see its a.emit call).
 */
export interface BackendEvents {
  /** FindLines: lines a Find in files search found, sent as it goes and tagged with the
   * token the search was started with (#979, #980). */
  'find:lines': { path: string; token: string; commit: string; lines: FoundLine[] }
  /** HistoryProgress: a repository's smart filter while its history search runs, and when
   * it ends (#981, #982); sent at most once a second. */
  'history:progress': { path: string; filter: app.TrailerFilterState }
  /** PushResult: what a push to a remote with several push URLs did at each (#926). */
  'push:result': { path: string; remote: string; refspec: string; dests: { url: string; state: string; detail?: string; name: string }[] }
  /** RepoChange: a repository on screen changed on disk, or came on screen and wants reading again. */
  'repo:changed': { path: string; kinds: ChangeKind[] }
  /** Another gitrevenge command asked for something: TakeCommandLine has it (#1327, #1329). */
  'cmdline:open': null
  /** UndoChange: a repository's undo or redo history changed. */
  'undo:changed': { path: string }
  /** ConfigChange: a config file outside a repository (the global one, or one open in the Git Config tab) changed. */
  'gitconfig:changed': { path: string }
  /** GraphProgress: how far a repository's commit graph has loaded. */
  'graph:progress': GraphProgress
  /** PatchTry: one patch's row in the apply preview, once its try finishes (#1022). */
  'patches:tried': app.PatchTry
  // app.DroppedFiles: files dropped on the window, now readable (#1025).
  'patches:dropped': { paths: string[] }
  /** TrailerProgress: how far reading a repository's trailers has got. */
  'trailers:progress': TrailerStatus & { path: string }
  /** The chips of pinned trailer keys on a repository's graph rows may have changed: its path. */
  'trailers:rows': string
  /** NetProgress: a fetch, pull, push or clone's progress. */
  'net:progress': { path: string; op: string; phase: string; percent: number; line: string }
  /** Prompt: git, ssh or a server is asking for a credential. */
  'askpass:prompt': Prompt
  /** The id of a prompt nobody answered in time. */
  'askpass:expired': string
  /** One repository's result in a group's batch fetch or pull. */
  'group:progress': app.BatchResult & { group: string }
  /** Something worth knowing that isn't an error in what was asked for. */
  notice: { path: string; message: string }
  /** BranchesCleaned: cleanup on pull deleted these. */
  'branches:cleaned': { path: string; branches: string[]; undoLabel: string; merged: boolean }
  /** ConflictResult: one branch's dry-run merge, for Insights. */
  'insights:conflict': ConflictInfo
}

/** Listens for a backend event, and returns the function that stops listening. */
export function onBackend<K extends keyof BackendEvents>(name: K, listen: (payload: BackendEvents[K]) => void): () => void {
  return listenFor(name, listen)
}
