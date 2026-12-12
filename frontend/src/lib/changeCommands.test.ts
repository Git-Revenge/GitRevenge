import { describe, expect, it, vi } from 'vitest'
import type * as git from '../../bindings/github.com/git-revenge/gitrevenge/internal/git/models.js'
import { changeCommands, changeSets, COMMIT_COMMAND, COMMIT_KEYS, type ChangesState } from './changeCommands'

const file = (path: string, index: string, workTree: string, more: Partial<git.FileStatus> = {}) =>
  ({ path, index, workTree, untracked: false, conflicted: false, submodule: false, added: 0, deleted: 0, ...more }) as git.FileStatus

const paths = (files: git.FileStatus[]) => files.map((f) => f.path)

describe('changeSets', () => {
  const files = [
    file('staged.txt', 'M', '.'),
    file('part.txt', 'M', 'M'),
    file('edited.txt', '.', 'M'),
    file('new.txt', '?', '?', { untracked: true }),
    file('both.txt', 'U', 'U', { conflicted: true }),
    file('lib/sub', '.', 'M', { submodule: true, submoduleChanges: true }),
    file('lib/moved', '.', 'M', { submodule: true, submoduleCommit: true }),
  ]
  const sets = changeSets(files)

  it('sorts files into the two lists, partly staged in both, conflicts on their own', () => {
    expect(paths(sets.conflicted)).toEqual(['both.txt'])
    expect(paths(sets.listed)).toEqual(['staged.txt', 'part.txt', 'edited.txt', 'new.txt', 'lib/sub', 'lib/moved'])
    expect(paths(sets.staged)).toEqual(['staged.txt', 'part.txt'])
    expect(paths(sets.unstaged)).toEqual(['part.txt', 'edited.txt', 'new.txt', 'lib/sub', 'lib/moved'])
  })

  it('leaves a submodule with nothing to stage out of Stage all, and every submodule out of Discard all and the stash', () => {
    expect(paths(sets.stageable)).toEqual(['part.txt', 'edited.txt', 'new.txt', 'lib/moved'])
    expect(paths(sets.discardable)).toEqual(['part.txt', 'edited.txt', 'new.txt'])
    expect(paths(sets.stashable)).toEqual(['staged.txt', 'part.txt', 'edited.txt', 'new.txt'])
  })

  it('leaves case clashes out of Stage all unless they are all there is', () => {
    const clash = file('README.md', '.', 'M', { caseClash: true })
    expect(paths(changeSets([clash, file('a.txt', '.', 'M')]).stageable)).toEqual(['a.txt'])
    expect(paths(changeSets([clash]).stageable)).toEqual(['README.md'])
  })
})

describe('changeCommands', () => {
  const run = { stageAll: vi.fn(), unstageAll: vi.fn(), discardAll: vi.fn(), stash: vi.fn(), pop: vi.fn(), apply: vi.fn(), amend: vi.fn(), commit: vi.fn() }
  const state = (s: Partial<ChangesState> = {}): ChangesState => ({ sets: null, canAmend: true, amending: false, stashed: false, reachable: true, operation: false, ...s })
  const shown = (s: ChangesState) =>
    changeCommands(s, run)
      .filter((c) => !c.hidden)
      .map((c) => c.id)
  const ALL = ['changes.stageAll', 'changes.unstageAll', 'changes.discardAll', 'changes.stash', 'changes.popStash', 'changes.applyStash', 'changes.amend', COMMIT_COMMAND]

  it('are all there whatever applies, so each can be given a key', () => {
    for (const s of [state(), state({ reachable: false }), state({ sets: changeSets([]), canAmend: false })]) {
      expect(changeCommands(s, run).map((c) => c.id)).toEqual(ALL)
    }
  })

  it('list only what would do something', () => {
    const mixed = changeSets([file('a.txt', 'M', '.'), file('b.txt', '.', 'M')])
    expect(shown(state({ sets: mixed, stashed: true }))).toEqual(ALL)
    expect(shown(state({ sets: changeSets([file('a.txt', 'M', '.')]) }))).toEqual(['changes.unstageAll', 'changes.stash', 'changes.amend', COMMIT_COMMAND])
    expect(shown(state({ sets: changeSets([file('b.txt', '.', 'M')]) }))).toEqual(['changes.stageAll', 'changes.discardAll', 'changes.stash', 'changes.amend'])
    // A clean working tree with a stash and a commit before it.
    expect(shown(state({ sets: changeSets([]), stashed: true }))).toEqual(['changes.popStash', 'changes.applyStash', 'changes.amend'])
  })

  it('list nothing about files until they are read, and nothing at all while the changes panel cannot show', () => {
    expect(shown(state({ stashed: true, canAmend: false }))).toEqual(['changes.popStash', 'changes.applyStash'])
    expect(shown(state({ sets: changeSets([file('a.txt', 'M', 'M')]), stashed: true, reachable: false }))).toEqual([])
  })

  it('offer Commit only with something to commit and no conflicts, and Amend only when it would tick the box', () => {
    const conflicted = changeSets([file('a.txt', 'M', '.'), file('c.txt', 'U', 'U', { conflicted: true })])
    expect(shown(state({ sets: conflicted }))).not.toContain(COMMIT_COMMAND)
    // Amending, nothing need be staged: the message alone can change.
    expect(shown(state({ sets: changeSets([]), amending: true }))).toEqual([COMMIT_COMMAND])
    expect(shown(state({ sets: changeSets([file('a.txt', 'M', '.')]), canAmend: false }))).toEqual(['changes.unstageAll', 'changes.stash', COMMIT_COMMAND])
  })

  it('give Commit its keys, except while an operation’s Continue has them', () => {
    const commit = (s: ChangesState) => changeCommands(s, run).find((c) => c.id === COMMIT_COMMAND)!
    expect(commit(state()).shortcut).toBe(COMMIT_KEYS)
    expect(commit(state({ operation: true })).shortcut).toBeUndefined()
    expect(changeCommands(state(), run).filter((c) => c.shortcut).map((c) => c.id)).toEqual([COMMIT_COMMAND])
  })

  it('run what they were given', () => {
    for (const c of changeCommands(state(), run)) void c.run()
    for (const f of Object.values(run)) expect(f).toHaveBeenCalledTimes(1)
  })
})
