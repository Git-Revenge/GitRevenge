import type { git } from '../../wailsjs/go/models'
import { session } from './session.svelte'

// A changed submodule is a row in the changes panel like a file, but it is a repository of its
// own, recorded here by the commit it's on (#1222). Only that commit can be staged here; what
// changed inside it is committed in its own tab.

/** Whether staging a row records something: a submodule only when its commit moved. */
export const canStage = (f: git.FileStatus) => !f.submodule || !!f.submoduleCommit

/** What changed in a submodule, as its row says it. */
export function submoduleNote(f: git.FileStatus, staged: boolean): string {
  if (staged) return f.index === 'M' ? 'submodule · new commit' : 'submodule'
  const what = [f.submoduleCommit && 'new commit', f.submoduleChanges && 'changes inside', f.submoduleUntracked && 'new files inside'].filter(Boolean)
  return ['submodule', ...what].join(' · ')
}

/** The row's longer word on it. */
export function submoduleTitle(f: git.FileStatus, staged: boolean): string {
  if (staged) return 'The commit recorded for this submodule is staged.'
  const inside = f.submoduleChanges || f.submoduleUntracked ? ' What changed inside it is committed there: open it as a tab.' : ''
  const moved = f.submoduleCommit ? ' The commit checked out in it isn’t the one recorded here: stage it to record that one.' : ''
  return `A repository of its own.${moved}${inside}`
}

/** What a diff of a submodule says, instead of reading it as a file: which commit it was
 * on, and is on. */
export function submoduleChange(c: git.FileContents): string {
  const short = (s: git.Side) => (s.commit ?? '').slice(0, 7)
  if (!c.old.exists) return c.new.commit ? `It came in at ${short(c.new)}.` : 'It came in.'
  if (!c.new.exists) return c.old.commit ? `It was taken out. It was at ${short(c.old)}.` : 'It was taken out.'
  if (!c.old.submodule) return 'It was a file before.'
  if (!c.new.submodule) return 'It’s a file now.'
  if (!c.new.commit) return `It isn’t checked out here. It’s recorded at ${short(c.old)}.`
  if (c.old.commit === c.new.commit) return `Its commit is still ${short(c.old)}. What changed is inside it, and is committed there.`
  return `Its commit moved from ${short(c.old)} to ${short(c.new)}.`
}

/** Opens a submodule as a tab of its own, as the Repository panel does. */
export const openSubmodule = (repo: string, rel: string) => session.open(repo.replace(/[\\/]+$/, '') + '/' + rel)
