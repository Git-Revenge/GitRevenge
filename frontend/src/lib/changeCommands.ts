import type * as git from '../../bindings/github.com/git-revenge/gitrevenge/internal/git/models.js'
import type { Command } from './commands.svelte'
import { canStage } from './submodule'

/** The Commit command's id, and its keys until the user gives it others (#1235). */
export const COMMIT_COMMAND = 'changes.commit'
export const COMMIT_KEYS = 'Mod+Enter'

/** The working tree's files as the changes panel's lists and buttons take them. */
export interface ChangeSets {
  conflicted: git.FileStatus[]
  /** Every file but the conflicted ones, which are listed on their own. */
  listed: git.FileStatus[]
  unstaged: git.FileStatus[]
  staged: git.FileStatus[]
  /** What Stage all covers. Case clashes aren't real edits, so they stay out unless they're
   * all there is. A submodule whose commit hasn't moved has nothing to stage (#1222). */
  stageable: git.FileStatus[]
  /** What Discard all covers: a submodule's own changes are its own to throw away (#1222). */
  discardable: git.FileStatus[]
  /** The files a stash can take. A submodule isn't one: git stash can't set aside what changed
   * in it, and with nothing else to save it saves nothing at all (#1220). */
  stashable: git.FileStatus[]
}

/** Sorts the working tree's files for the changes panel, and for the palette's commands that
 * do what its buttons do, so the two never disagree about what a button covers. */
export function changeSets(files: git.FileStatus[]): ChangeSets {
  const listed = files.filter((f) => !f.conflicted)
  const unstaged = listed.filter((f) => f.untracked || f.workTree !== '.')
  const can = unstaged.filter(canStage)
  const real = can.filter((f) => !f.caseClash)
  return {
    conflicted: files.filter((f) => f.conflicted),
    listed,
    unstaged,
    staged: listed.filter((f) => !f.untracked && f.index !== '.'),
    stageable: real.length ? real : can,
    discardable: unstaged.filter((f) => !f.submodule),
    stashable: listed.filter((f) => !f.submodule),
  }
}

/** What decides which of the changes commands apply. */
export interface ChangesState {
  /** The working tree's files, sorted by changeSets; null until they've been read. */
  sets: ChangeSets | null
  /** HEAD has a commit, so there's one to amend. */
  canAmend: boolean
  /** The changes panel has Amend ticked. */
  amending: boolean
  /** There's a stash to pop or apply. */
  stashed: boolean
  /** The changes panel can be shown: not while the conflict tool or the rebase editor has the
   * screen. */
  reachable: boolean
  /** A merge, rebase or the like is in progress, whose Continue has Commit's keys outside the
   * commit box (op.continue in OperationBanner). */
  operation: boolean
}

/** What each command does. */
export interface ChangesActions {
  stageAll: () => unknown
  unstageAll: () => unknown
  discardAll: () => unknown
  stash: () => unknown
  pop: () => unknown
  apply: () => unknown
  amend: () => unknown
  commit: () => unknown
}

/**
 * The changes panel's buttons as commands (#1235). They're always there while a repository is
 * open, so any of them can be given a key, and the palette lists each one only while it would
 * do something.
 */
export function changeCommands(s: ChangesState, run: ChangesActions): Command[] {
  const sets = s.sets
  const unless = (applies: boolean) => !s.reachable || !applies
  const committable = !!sets && !sets.conflicted.length && (s.amending ? s.canAmend : sets.staged.length > 0)
  return [
    { id: 'changes.stageAll', group: 'Changes', title: 'Stage all changes', keywords: 'add everything index', hidden: unless(!!sets?.stageable.length), run: run.stageAll },
    { id: 'changes.unstageAll', group: 'Changes', title: 'Unstage all changes', keywords: 'reset index', hidden: unless(!!sets?.staged.length), run: run.unstageAll },
    { id: 'changes.discardAll', group: 'Changes', title: 'Discard all unstaged changes…', keywords: 'revert restore throw away', hidden: unless(!!sets?.discardable.length), run: run.discardAll },
    { id: 'changes.stash', group: 'Changes', title: 'Stash changes…', keywords: 'set aside save shelve', hidden: unless(!!sets?.stashable.length), run: run.stash },
    { id: 'changes.popStash', group: 'Changes', title: 'Pop the latest stash', keywords: 'unstash restore bring back', hidden: unless(s.stashed), run: run.pop },
    { id: 'changes.applyStash', group: 'Changes', title: 'Apply the latest stash', keywords: 'unstash restore keep', hidden: unless(s.stashed), run: run.apply },
    { id: 'changes.amend', group: 'Changes', title: 'Amend the last commit', keywords: 'fix change redo message', hidden: unless(s.canAmend && !s.amending), run: run.amend },
    // While an operation waits, its Continue has these keys outside the commit box.
    { id: COMMIT_COMMAND, group: 'Changes', title: 'Commit', keywords: 'save record', ...(s.operation ? {} : { shortcut: COMMIT_KEYS }), hidden: unless(committable), run: run.commit },
  ]
}
