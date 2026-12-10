// How the footer names a repository's formats (#1296). Git 3.0 changes both defaults, from
// sha1 objects and files refs to sha256 and reftable; a repository may use either of each.

export interface Formats {
  objects: string
  refs: string
}

export type FormatKind = 'git2' | 'git3' | 'mixed'

export function formatKind(f: Formats): FormatKind {
  if (f.objects === 'sha1' && f.refs === 'files') return 'git2'
  if (f.objects === 'sha256' && f.refs === 'reftable') return 'git3'
  return 'mixed'
}

/** The button's words: "git 2", "git 3", or the two parts of a mix, "sha1 · reftable". */
export function formatLabel(f: Formats): string {
  const kind = formatKind(f)
  if (kind === 'git2') return 'git 2'
  if (kind === 'git3') return 'git 3'
  return `${f.objects} · ${f.refs}`
}

/** The details panel's heading. */
export function formatTitle(f: Formats): string {
  const kind = formatKind(f)
  if (kind === 'git2') return 'This repo uses the git 2 format'
  if (kind === 'git3') return 'This repo uses the git 3 format'
  return 'This repo mixes the git 2 and git 3 formats'
}

/** How long a full commit id is in this repository, or 0 for a hash git may add later. */
export function idLength(f: Formats): number {
  if (f.objects === 'sha1') return 40
  if (f.objects === 'sha256') return 64
  return 0
}
