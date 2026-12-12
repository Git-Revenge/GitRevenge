import { describe, expect, it } from 'vitest'
import type * as git from '../../bindings/github.com/git-revenge/gitrevenge/internal/git/models.js'
import { canStage, commitSubmoduleNote, insideSaid, moveWords, submoduleChange, submoduleNote, submoduleTitle } from './submodule'

const status = (over: Partial<git.FileStatus>) => ({ path: 'lib', index: '.', workTree: 'M', untracked: false, conflicted: false, submodule: true, added: 0, deleted: 0, ...over }) as git.FileStatus
const move = (n: number, back: number, unknown?: string) => ({ new: n, back, unknown }) as git.SubmoduleMove
const side = (over: Partial<git.Side>) => ({ exists: true, text: '', size: 0, submodule: true, ...over }) as git.Side
const contents = (old: Partial<git.Side>, now: Partial<git.Side>) => ({ path: 'lib', kind: 'submodule', old: side(old), new: side(now) }) as unknown as git.FileContents

describe('a submodule in the changes panel (#1222)', () => {
  it('can be staged only when its commit moved', () => {
    expect(canStage(status({ submoduleChanges: true }))).toBe(false)
    expect(canStage(status({ submoduleUntracked: true }))).toBe(false)
    expect(canStage(status({ submoduleCommit: true, submoduleChanges: true }))).toBe(true)
    expect(canStage(status({ submodule: false }))).toBe(true)
  })

  it('says what changed in it', () => {
    expect(submoduleNote(status({ submoduleChanges: true }), false)).toBe('submodule · changes inside')
    expect(submoduleNote(status({ submoduleCommit: true, submoduleUntracked: true, unstagedMove: move(1, 0) }), false)).toBe('submodule · 1 new commit · new files inside')
    expect(submoduleNote(status({ index: 'M', workTree: '.', stagedMove: move(2, 0) }), true)).toBe('submodule · 2 new commits')
    expect(submoduleNote(status({ index: 'A', workTree: '.' }), true)).toBe('submodule')
  })

  it('opened, says which commit it was on and is on', () => {
    const a = 'a'.repeat(40)
    const b = 'b'.repeat(40)
    expect(submoduleChange(contents({ commit: a }, { commit: b }))).toBe('Its commit moved from aaaaaaa to bbbbbbb.')
    expect(submoduleChange(contents({ commit: a }, { commit: a }))).toBe('Its commit is still aaaaaaa. What changed is inside it, and is committed there.')
    expect(submoduleChange(contents({ exists: false, submodule: false }, { commit: b }))).toBe('It came in at bbbbbbb.')
    expect(submoduleChange(contents({ commit: a }, { exists: false, submodule: false }))).toBe('It was taken out. It was at aaaaaaa.')
    expect(submoduleChange(contents({ commit: a }, { commit: '' }))).toBe('It isn’t checked out here. It’s recorded at aaaaaaa.')
  })
})

describe('which way a submodule moved (#1240)', () => {
  it('says it in a few words', () => {
    expect(moveWords(move(3, 0))).toBe('3 new commits')
    expect(moveWords(move(1, 0))).toBe('1 new commit')
    expect(moveWords(move(0, 2))).toBe('2 commits back')
    expect(moveWords(move(0, 1))).toBe('1 commit back')
    expect(moveWords(move(1200, 3))).toBe('1,200 new, 3 back')
    // Not counted, or not to be read: only that it changed.
    expect(moveWords(undefined)).toBe('commit changed')
    expect(moveWords(move(0, 0, 'missing'))).toBe('commit changed')
    expect(moveWords(move(0, 0, 'not-checked-out'))).toBe('commit changed')
  })

  it('says in its title what staging it would record', () => {
    const moved = (m: git.SubmoduleMove) => submoduleTitle(status({ submoduleCommit: true, unstagedMove: m }), false)
    expect(moved(move(0, 1))).toBe(
      'A repository of its own. The commit checked out in it is 1 commit behind the one recorded here: recording it would take back that commit. Update, in its diff, checks out the one recorded.',
    )
    expect(moved(move(2, 1))).toBe('A repository of its own. The commit checked out in it is on another line from the one recorded here: 2 ahead and 1 behind. Stage it to record it.')
    expect(moved(move(0, 0, 'missing'))).toBe(
      'A repository of its own. The commit checked out in it isn’t the one recorded here, and it hasn’t got that one to compare them: fetch in its tab. Stage it to record it.',
    )
    expect(submoduleTitle(status({ index: 'M', workTree: '.', stagedMove: move(0, 2) }), true)).toBe(
      'The commit recorded for this submodule is staged. The staged one is 2 commits behind the one the last commit records: recording it would take back those commits.',
    )
  })

  it('in a commit’s file list', () => {
    const change = (over: Partial<git.FileChange>) => ({ status: 'M', path: 'lib', added: 0, deleted: 0, submodule: true, ...over }) as git.FileChange
    expect(commitSubmoduleNote(change({ move: move(0, 4) }))).toBe('submodule · 4 commits back')
    expect(commitSubmoduleNote(change({}))).toBe('submodule · commit changed')
    expect(commitSubmoduleNote(change({ status: 'A' }))).toBe('submodule')
  })

  it('counts what isn’t committed in it', () => {
    expect(insideSaid({ changed: 2, untracked: 1 })).toBe('Not committed in it: 2 changed files and 1 new file.')
    expect(insideSaid({ changed: 0, untracked: 3 })).toBe('Not committed in it: 3 new files.')
    expect(insideSaid({ changed: 0, untracked: 0 })).toBe('')
  })
})
