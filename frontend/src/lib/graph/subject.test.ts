import { describe, expect, it } from 'vitest'
import { makeLinker } from '../links/links'
import { saySubject } from './subject'

const rule = { name: 'Jira', pattern: '\\b[A-Z][A-Z0-9]+-\\d+\\b', url: 'https://jira.example.com/browse/{0}', in: ['message', 'trailers', 'branches'], enabled: true, shadowed: false, problem: '' }
const linker = makeLinker({ web: true, rules: [rule] } as never)
const say = (subject: string, parents = 1, sync = false) => saySubject({ subject, parents, sync }, linker)

// #1204: merge subjects said what the lanes show, and keys were lost among the words.
describe('what a row says', () => {
  it('says what a merge in git’s wording brought in', () => {
    expect(say("Merge branch 'feature/HB-4385-create-4-2-sp2' into develop", 2)).toEqual({ key: '', text: 'Merged feature/HB-4385-create-4-2-sp2', quiet: false })
    expect(say("Merge branch 'topic'", 2)).toEqual({ key: '', text: 'Merged topic', quiet: false })
  })

  it('says a back-merge and a pull quietly', () => {
    expect(say("Merge branch 'develop' into feature/HB-4402", 2, true)).toEqual({ key: '', text: 'Brought in develop', quiet: true })
    expect(say("Merge remote-tracking branch 'origin/develop' into develop", 2, true)).toEqual({ key: '', text: 'Pulled origin/develop', quiet: true })
    expect(say("Merge branch 'main' of github.com:acme/harbor", 2, true)).toEqual({ key: '', text: 'Pulled main from github.com:acme/harbor', quiet: true })
  })

  // #1224: GitLab quotes the branch merged into as well.
  it('reads GitLab’s merge subjects, the branch merged into in quotes', () => {
    expect(say("Merge branch 'release/4.2' into 'main'", 2)).toEqual({ key: '', text: 'Merged release/4.2', quiet: false })
    expect(say("Merge branch 'baseline' into 'feature/x'", 2, true)).toEqual({ key: '', text: 'Brought in baseline', quiet: true })
    expect(say("Merge branch 'main' into 'main'", 2, true)).toEqual({ key: '', text: 'Pulled main', quiet: true })
  })

  it('keeps a merge’s own words, and a one-parent commit that only looks like a merge', () => {
    expect(say('Merge pull request #12 from acme/topic', 2).text).toBe('Merge pull request #12 from acme/topic')
    expect(say("Merge branch 'a' into b").text).toBe("Merge branch 'a' into b")
  })

  it('sets a key the repository’s links know apart at the start', () => {
    expect(say('HB-4402: add AD servers to the resolver')).toEqual({ key: 'HB-4402', text: 'add AD servers to the resolver', quiet: false })
    expect(say('HB-4415 fix checkout of the SP branch')).toEqual({ key: 'HB-4415', text: 'fix checkout of the SP branch', quiet: false })
    expect(say('[HB-12] tidy the docs')).toEqual({ key: 'HB-12', text: 'tidy the docs', quiet: false })
    expect(say('HB-77 — keep the cache')).toEqual({ key: 'HB-77', text: 'keep the cache', quiet: false })
  })

  it('leaves a key that isn’t at the start, a web address, and a key alone as they are', () => {
    expect(say('Fix the docs for HB-12').key).toBe('')
    expect(say('https://example.com is down').key).toBe('')
    expect(say('HB-12').text).toBe('HB-12')
    // With no rules, nothing is a key.
    expect(saySubject({ subject: 'HB-12 tidy', parents: 1 }, makeLinker(null)).key).toBe('')
    expect(saySubject({ subject: 'HB-12 tidy', parents: 1 }).key).toBe('')
  })
})
