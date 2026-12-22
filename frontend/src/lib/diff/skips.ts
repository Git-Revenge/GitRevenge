import type * as git from '../../../bindings/github.com/git-revenge/gitrevenge/internal/git/models.js'

// The commits a project lists for blame to look past, such as a formatter's run (#1403): what the
// switch in the blame view's header says, what's wrong with a list, and what was chosen for each
// repository on this computer.

type SkipStore = Pick<Storage, 'getItem' | 'setItem'>
const onKey = (path: string) => `gitrevenge.blameSkip:${path}`
const seenKey = (path: string) => `gitrevenge.blameSkipSeen:${path}`

/** Whether a repository's listed commits are skipped: they are until turned off. */
export function loadSkip(path: string, store: SkipStore): boolean {
  try {
    return store.getItem(onKey(path)) !== 'off'
  } catch {
    return true
  }
}

export function saveSkip(path: string, on: boolean, store: SkipStore) {
  try {
    store.setItem(onKey(path), on ? 'on' : 'off')
  } catch {
    // Storage unavailable: the choice lasts for this view only.
  }
}

/** The problems with a repository's lists, without the ones dismissed. One that changes, as a
 * list that's edited but still wrong does, comes back. */
export function freshProblems(problems: git.SkipProblem[], path: string, store: SkipStore): git.SkipProblem[] {
  const seen = readSeen(path, store)
  return problems.filter((p) => !seen.includes(JSON.stringify(p)))
}

/** Remembers a problem as dismissed. all are the ones there now: any other remembered is gone,
 * and forgotten, so it says so if it comes back. */
export function dismissProblem(p: git.SkipProblem, all: git.SkipProblem[], path: string, store: SkipStore) {
  const now = all.map((x) => JSON.stringify(x))
  const seen = [...readSeen(path, store), JSON.stringify(p)].filter((s, i, a) => now.includes(s) && a.indexOf(s) === i)
  try {
    store.setItem(seenKey(path), JSON.stringify(seen))
  } catch {
    // Storage unavailable: it's back the next time the view opens.
  }
}

function readSeen(path: string, store: SkipStore): string[] {
  try {
    const v: unknown = JSON.parse(store.getItem(seenKey(path)) ?? '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}

const count = (n: number, one: string, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** The switch's tooltip: how many commits, and which lists they're from. */
export function skipTitle(list: Pick<git.SkipList, 'commits' | 'files'>, on: boolean): string {
  return `${on ? 'Skipping' : 'Skip'} the ${count(list.commits, 'commit')} listed in ${(list.files ?? []).join(' and ')}`
}

/** What's wrong with a list, and what that costs. commits is how many are skipped all the same. */
export function problemText(p: git.SkipProblem, commits: number): string {
  const none = 'No commit from it is skipped.'
  switch (p.kind) {
    case 'line': {
      const more = p.more ? `, and so ${p.more === 1 ? 'is' : 'are'} ${count(p.more, 'more line')} like it` : ''
      const rest = commits === 0 ? 'No commit is skipped.' : commits === 1 ? 'The other commit listed is skipped.' : `The other ${commits.toLocaleString()} commits listed are skipped.`
      return `Line ${p.line} of ${p.file} isn’t a full commit ID, so it’s left out${more}: ${p.text}. ${rest}`
    }
    case 'missing':
      return `The setting blame.ignoreRevsFile names ${p.file}, which isn’t there. ${none}`
    case 'link':
      return `${p.file} is a link, and git doesn’t follow one here. ${none}`
    case 'large':
      return `${p.file} is too big for a list of commits. ${none}`
    default:
      return `${p.file} can’t be read. ${none}`
  }
}

/** Why a commit can't go on or off a list from here (#1418), or "" when it can. */
export function placeText(p: Pick<git.SkipPlace, 'listed' | 'file' | 'why'>): string {
  switch (p.why) {
    case '':
      return ''
    case 'outside':
      return `It’s listed in ${p.file}, which isn’t one of this project’s files. Take it out there.`
    case 'link':
      return `${p.file} is a link, and git doesn’t follow one here.`
    case 'missing':
      return `${p.file} is part of the project, but isn’t in your working tree. Bring it back first.`
    case 'large':
      return `${p.file} is too big for a list of commits.`
    default:
      return `${p.file} can’t be read.`
  }
}

/** Whether the list is a file of the repository, which Open in editor can open. */
export function inRepository(p: Pick<git.SkipProblem, 'file' | 'kind'>): boolean {
  return (p.kind === 'line' || p.kind === 'large') && !/^([a-z]:|[\\/~])/i.test(p.file) && !p.file.split(/[\\/]/).includes('..')
}
