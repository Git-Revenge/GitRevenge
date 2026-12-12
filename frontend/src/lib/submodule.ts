import type * as git from '../../bindings/github.com/git-revenge/gitrevenge/internal/git/models.js'
import { session } from './session.svelte'

// A changed submodule is a row in the changes panel like a file, but it is a repository of its
// own, recorded here by the commit it's on (#1222). Only that commit can be staged here; what
// changed inside it is committed in its own tab. Which way that commit moved is read inside it
// (#1240): staging one left behind by a pull would take back the commits the pull recorded.

const count = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** Whether staging a row records something: a submodule only when its commit moved. */
export const canStage = (f: git.FileStatus) => !f.submodule || !!f.submoduleCommit

/** Which way a submodule's commit moved, in a few words: "3 new commits", "2 commits back". */
export function moveWords(m: git.SubmoduleMove | null | undefined): string {
  if (!m || m.unknown || (!m.new && !m.back)) return 'commit changed'
  if (!m.back) return count(m.new, 'new commit', 'new commits')
  if (!m.new) return `${count(m.back, 'commit', 'commits')} back`
  return `${m.new.toLocaleString()} new, ${m.back.toLocaleString()} back`
}

/** The same in a sentence, for a row's title: from and to name the two commits. */
function moveSaid(m: git.SubmoduleMove | null | undefined, to: string, from: string): string {
  if (!m || m.unknown === 'not-checked-out' || (!m.unknown && !m.new && !m.back)) return `${to} isn’t ${from}.`
  if (m.unknown) return `${to} isn’t ${from}, and it hasn’t got that one to compare them: fetch in its tab.`
  if (!m.back) return `${to} is ${count(m.new, 'commit', 'commits')} ahead of ${from}.`
  if (!m.new) return `${to} is ${count(m.back, 'commit', 'commits')} behind ${from}: recording it would take back ${m.back === 1 ? 'that commit' : 'those commits'}.`
  return `${to} is on another line from ${from}: ${m.new.toLocaleString()} ahead and ${m.back.toLocaleString()} behind.`
}

/** What changed in a submodule, as its row says it. */
export function submoduleNote(f: git.FileStatus, staged: boolean): string {
  if (staged) return f.index === 'M' ? `submodule · ${moveWords(f.stagedMove)}` : 'submodule'
  const what = [f.submoduleCommit && moveWords(f.unstagedMove), f.submoduleChanges && 'changes inside', f.submoduleUntracked && 'new files inside'].filter(Boolean)
  return ['submodule', ...what].join(' · ')
}

/** The row's longer word on it. */
export function submoduleTitle(f: git.FileStatus, staged: boolean): string {
  if (staged) {
    const moved = f.index === 'M' ? ` ${moveSaid(f.stagedMove, 'The staged one', 'the one the last commit records')}` : ''
    return `The commit recorded for this submodule is staged.${moved}`
  }
  const inside = f.submoduleChanges || f.submoduleUntracked ? ' What changed inside it is committed there: open it as a tab.' : ''
  const m = f.unstagedMove
  const behind = m && !m.unknown && m.back && !m.new
  const moved = f.submoduleCommit
    ? ` ${moveSaid(m, 'The commit checked out in it', 'the one recorded here')} ${behind ? 'Update, in its diff, checks out the one recorded.' : 'Stage it to record it.'}`
    : ''
  return `A repository of its own.${moved}${inside}`
}

/** A submodule's change in a commit's file list (#1240): which way its commit moved. */
export function commitSubmoduleNote(f: git.FileChange): string {
  return f.status === 'M' ? `submodule · ${moveWords(f.move)}` : 'submodule'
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

/** The two commits of a submodule's diff, as the list of commits between names them (#1240). */
export function sidesOf(mode: string): { old: string; new: string } {
  if (mode === 'unstaged') return { old: 'the commit recorded here', new: 'the one checked out' }
  if (mode === 'staged') return { old: 'the last commit’s', new: 'the staged one' }
  return { old: 'the one recorded before', new: 'the one this commit records' }
}

/** What isn't committed inside a submodule, in a sentence, or '' for nothing. */
export function insideSaid(l: Pick<git.SubmoduleLog, 'changed' | 'untracked'>): string {
  const parts = [l.changed && count(l.changed, 'changed file', 'changed files'), l.untracked && count(l.untracked, 'new file', 'new files')].filter(Boolean)
  return parts.length ? `Not committed in it: ${parts.join(' and ')}.` : ''
}

/** Opens a submodule as a tab of its own, as the Repository panel does. */
export const openSubmodule = (repo: string, rel: string) => session.open(repo.replace(/[\\/]+$/, '') + '/' + rel)
