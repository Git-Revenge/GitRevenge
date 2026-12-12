import { describe, expect, it } from 'vitest'
import { untouched } from './commitTemplate'
import type * as git from '../../bindings/github.com/git-revenge/gitrevenge/internal/git/models.js'

const template = (summary: string, body = ''): git.CommitTemplate => ({ path: '/home/emily/.gitmessage', summary, body, notes: [], problem: '' })

describe('the commit template, untouched', () => {
  const t = template('[TIDE-] ', 'Why:\n\nHow:')

  it('is the box as the template left it, give or take spacing and blank lines', () => {
    expect(untouched(t, '[TIDE-] ', 'Why:\n\nHow:')).toBe(true)
    expect(untouched(t, '  [TIDE-]', '\n\nWhy:   \nHow:\n\n')).toBe(true)
  })

  it('is no longer once anything is said', () => {
    expect(untouched(t, '[TIDE-12] Fix the tide tables', 'Why:\n\nHow:')).toBe(false)
    expect(untouched(t, '[TIDE-]', 'Why: they were an hour out\n\nHow:')).toBe(false)
    expect(untouched(t, '[TIDE-]', '')).toBe(false)
  })

  it('never is for a template of notes alone, or none', () => {
    expect(untouched(template(''), '', '')).toBe(false)
    expect(untouched(null, '', '')).toBe(false)
  })
})
