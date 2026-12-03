// What a row says for its subject (#1204). Half a busy history's rows read "Merge branch …
// into …", which repeats what the lanes show and pushes the words that matter off the row. A
// merge in git's own wording says what came in instead, and a ticket key the repository's
// smart links know is set apart at the start. Only git's wording and the repository's own
// link rules are read: never a guess at a team's conventions.
import type { Linker } from '../links/links'
import type { Row } from './rowCache'

export interface Said {
  /** A ticket key from the start of the subject, drawn apart before the rest; or ''. */
  key: string
  /** The rest of the subject, or what a merge brought in. */
  text: string
  /** A back-merge or a pull: said in a quiet ink. */
  quiet: boolean
}

/** The subjects git writes for a merge of one branch, and GitLab's, which quote the branch
 * merged into as well (#1224): as Go's mergeWords (graph/syncmerge.go). 1 is set for a
 * remote-tracking branch, 2 is the branch, 3 is " of <where>" and 4 the where, 5 the branch
 * merged into, without its quotes. */
const MERGE = /^Merge (remote-tracking )?branch '([^']+)'( of (\S+))?(?: into '?([^'\s]+)'?)?$/

/** Brackets a key can come in at the start of a subject: "[HB-12] …", "(HB-12) …". */
const WRAPPED = /^[[(]([^\])]+)[\])]\s*/

/** A key's separator from the words after it. */
const AFTER_KEY = /^[\s:–—-]+/

export function saySubject(row: Pick<Row, 'subject' | 'parents' | 'sync'>, linker?: Linker): Said {
  const subject = row.subject
  if (row.parents > 1) {
    const m = MERGE.exec(subject)
    if (m) {
      const [, remote, branch, , where, into] = m
      // A pull brings a branch's own copy in: from a remote-tracking branch, or from a URL.
      const own = remote ? branch.slice(branch.indexOf('/') + 1) : branch
      const pull = row.sync && (into ? own === into : !!(remote || where))
      if (pull) return { key: '', text: where ? `Pulled ${branch} from ${where}` : `Pulled ${branch}`, quiet: true }
      if (row.sync) return { key: '', text: `Brought in ${branch}`, quiet: true }
      return { key: '', text: `Merged ${branch}`, quiet: false }
    }
  }
  if (linker) {
    const wrapped = WRAPPED.exec(subject)
    const head = wrapped ? wrapped[1] : subject
    const hit = linker.find(head, 'message')[0]
    // A rule's key, not a web address, right at the start (or the whole of the brackets).
    if (hit && hit.rule && head.startsWith(hit.text) && (!wrapped || hit.text === wrapped[1])) {
      const rest = wrapped ? subject.slice(wrapped[0].length) : subject.slice(hit.text.length).replace(AFTER_KEY, '')
      if (rest) return { key: hit.text, text: rest, quiet: false }
    }
  }
  return { key: '', text: subject, quiet: false }
}
