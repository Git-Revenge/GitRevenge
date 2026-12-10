import { describe, expect, it } from 'vitest'
import { formatKind, formatLabel, formatTitle, idLength } from './repoFormat'

describe('repo format', () => {
  it('names git 2 and git 3 repositories by their version', () => {
    expect(formatKind({ objects: 'sha1', refs: 'files' })).toBe('git2')
    expect(formatLabel({ objects: 'sha1', refs: 'files' })).toBe('git 2')
    expect(formatKind({ objects: 'sha256', refs: 'reftable' })).toBe('git3')
    expect(formatLabel({ objects: 'sha256', refs: 'reftable' })).toBe('git 3')
    expect(formatTitle({ objects: 'sha256', refs: 'reftable' })).toBe('This repo uses the git 3 format')
  })

  it('names the parts of a mix rather than picking a version', () => {
    const mix = { objects: 'sha1', refs: 'reftable' }
    expect(formatKind(mix)).toBe('mixed')
    expect(formatLabel(mix)).toBe('sha1 · reftable')
    expect(formatTitle(mix)).toBe('This repo mixes the git 2 and git 3 formats')
    expect(formatLabel({ objects: 'sha256', refs: 'files' })).toBe('sha256 · files')
  })

  it('knows how long a commit id is', () => {
    expect(idLength({ objects: 'sha1', refs: 'files' })).toBe(40)
    expect(idLength({ objects: 'sha256', refs: 'files' })).toBe(64)
    expect(idLength({ objects: 'blake3', refs: 'files' })).toBe(0)
  })
})
