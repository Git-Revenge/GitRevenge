import { describe, expect, it } from 'vitest'
import type { git } from '../../wailsjs/go/models'
import { canStage, submoduleChange, submoduleNote } from './submodule'

const status = (over: Partial<git.FileStatus>) => ({ path: 'lib', index: '.', workTree: 'M', untracked: false, conflicted: false, submodule: true, added: 0, deleted: 0, ...over }) as git.FileStatus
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
    expect(submoduleNote(status({ submoduleCommit: true, submoduleUntracked: true }), false)).toBe('submodule · new commit · new files inside')
    expect(submoduleNote(status({ index: 'M', workTree: '.' }), true)).toBe('submodule · new commit')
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
