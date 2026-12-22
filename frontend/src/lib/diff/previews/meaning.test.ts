import { describe, expect, it } from 'vitest'
import { boxesMatching, compareMeaning, flowText, inWords, labelText, meaningOf, meaningSummary, type Meaning } from './meaning'
import { parseStructured } from './structured'

const read = (path: string, text: string): Meaning | null => {
  const p = parseStructured(path, text)
  if (!p.ok) throw new Error(p.error)
  return meaningOf(path, p.value)
}
const WF = '.github/workflows/ci.yml'
const workflow = (text: string) => read(WF, text)!
const compose = (text: string) => read('compose.yaml', text)!
const lines = (m: Meaning) => Object.fromEntries(m.boxes.map((b) => [b.id, [b.title, ...b.lines]]))
const arrows = (m: Meaning) => m.arrows.map((a) => `${a.from}>${a.to}${a.label ? ` ${a.label}` : ''}`)
const paint = { changed: { stroke: '#c0c' }, added: { fill: '#fce', stroke: '#c0c' }, removed: { mute: '#777' }, match: { fill: '#cff', stroke: '#088' } }

describe('which files mean a graph', () => {
  const jobs = 'on: push\njobs:\n  a: { runs-on: x }\n'
  const services = 'services:\n  a: { image: x }\n'
  it('go by name and by what they hold', () => {
    for (const p of [WF, 'sub/.github/workflows/x.yaml', '.gitea/workflows/x.yml', '.forgejo/workflows/x.yml']) expect(read(p, jobs)?.kind).toBe('jobs')
    for (const p of ['compose.yaml', 'compose.yml', 'docker-compose.yml', 'dev/docker-compose.override.yml', 'compose.dev.yaml']) expect(read(p, services)?.kind).toBe('services')
  })
  it('leave every other file as data', () => {
    for (const p of ['ci.yml', '.github/dependabot.yml', '.github/workflows/sub/x.yml', 'compose.yaml', 'jobs.json']) expect(read(p, p.endsWith('json') ? '{"jobs":{"a":{}}}' : jobs)).toBeNull()
    for (const p of ['services.yaml', 'mycompose.yaml', 'composer.yaml', WF]) expect(read(p, services)).toBeNull()
    for (const text of ['', 'jobs:\n', 'jobs: []\n', 'jobs: {}\n', 'jobs:\n  a: 1\n', '- jobs\n', `${jobs}---\n${jobs}`]) expect(read(WF, text)).toBeNull()
  })
})

describe('a workflow', () => {
  const m = workflow(`
on: { push: { branches: [main] }, pull_request: }
jobs:
  build: { runs-on: ubuntu-latest, steps: [{ run: make }, { run: test }] }
  test:
    name: Test it
    needs: build
    runs-on: \${{ matrix.os }}
    if: \${{ github.ref == 'refs/heads/main' }}
    strategy: { matrix: { os: [a, b], node: [22], include: [{ os: c }] } }
    steps: [{ run: x }]
  each: { name: "On \${{ matrix.os }}", runs-on: [self-hosted, arm], strategy: { matrix: "\${{ fromJSON(x) }}" } }
  deploy: { needs: [build, test, build, gone], uses: ./.github/workflows/deploy.yml }
`)
  it('says what each job is', () => {
    expect(lines(m)).toEqual({
      build: ['build', 'ubuntu-latest · 2 steps'],
      test: ['Test it', 'test', 'matrix.os · 1 step', 'for each os, node', "if github.ref == 'refs/heads/main'"],
      each: ['each', 'self-hosted, arm', 'a matrix'],
      deploy: ['deploy', 'calls ./.github/workflows/deploy.yml'],
      gone: ['gone', 'not in this file'],
    })
  })
  it('has an arrow for each need, once', () => {
    expect(arrows(m)).toEqual(['build>test', 'build>deploy', 'test>deploy', 'gone>deploy'])
  })
  it('is summed up without the one that isn’t there', () => {
    expect(meaningSummary(m)).toBe('4 jobs · on push, pull_request')
    expect(meaningSummary(workflow('on: [a, b, c, d, e]\njobs: { x: {} }\n'))).toBe('1 job · on a, b, c and 2 more')
    expect(inWords(m)[3]).toBe('deploy, calls ./.github/workflows/deploy.yml. Waits for build, Test it, gone.')
    expect(inWords(m)[0]).toBe('build, ubuntu-latest · 2 steps. Waits for nothing.')
  })
})

describe('a Compose file', () => {
  it('says what each service is and how it waits', () => {
    const m = compose(`
services:
  web: { build: ./web, ports: ["80:80", { target: 443, published: 8443 }], depends_on: [api] }
  api:
    build: { dockerfile: x }
    depends_on:
      db: { condition: service_healthy }
      migrate: { condition: service_completed_successfully }
      cache: { condition: service_started, required: false }
  migrate: { image: tide/migrate }
  db: { image: "postgres:17" }
  cache: { image: valkey, profiles: [dev, test] }
  bare:
`)
    expect(lines(m)).toEqual({
      web: ['web', 'built from ./web', 'ports 80:80, 8443:443'],
      api: ['api', 'built from .'],
      migrate: ['migrate', 'tide/migrate'],
      db: ['db', 'postgres:17'],
      cache: ['cache', 'valkey', 'only with dev or test'],
      bare: ['bare'],
    })
    expect(arrows(m)).toEqual(['api>web', 'db>api healthy', 'migrate>api finished', 'cache>api optional'])
  })
  it('follows what << brings in, its own keys first', () => {
    const m = compose('x-base: &base { image: one, depends_on: [db] }\nservices:\n  a: { <<: *base }\n  b: { <<: [*base], image: two }\n  db: { image: pg }\n')
    expect(lines(m)).toMatchObject({ a: ['a', 'one'], b: ['b', 'two'] })
    expect(arrows(m)).toEqual(['db>a', 'db>b'])
  })
})

describe('what a version changed', () => {
  const was = workflow('on: push\njobs:\n  a: { runs-on: x }\n  b: { needs: a, runs-on: x }\n  c: { needs: b, runs-on: x }\n')
  const now = workflow('on: push\njobs:\n  a: { runs-on: x }\n  b: { runs-on: y, needs: a }\n  d: { needs: [a, b], runs-on: x }\n')
  it('is found by job, and what went is put back', () => {
    const c = compareMeaning(was, now)
    expect([[...c.changed], [...c.added], [...c.removed]]).toEqual([['b'], ['d'], ['c']])
    expect(c.meaning.boxes.map((b) => b.id)).toEqual(['a', 'b', 'd', 'c'])
    expect(c.meaning.arrows.map((a) => a.from + a.to)).toEqual(['ab', 'ad', 'bd', 'bc'])
    const text = flowText(c.meaning, paint, c, new Set())
    expect(text).toContain('class n1 changed')
    expect(text).toContain('class n2 added')
    expect(text).toContain('class n3 removed')
    expect(text).toContain('linkStyle 1,2 stroke:#c0c')
    expect(text).toContain('linkStyle 3 stroke:#777')
  })
  it('counts a name that isn’t in the file as nothing, and a job still needed as removed', () => {
    const c = compareMeaning(was, workflow('jobs:\n  b: { needs: a, runs-on: x }\n  c: { needs: [b, new], runs-on: x }\n'))
    expect([[...c.changed], [...c.added], [...c.removed]]).toEqual([['c'], [], ['a']])
    expect(c.meaning.boxes.map((b) => b.id)).toEqual(['b', 'c', 'a', 'new'])
  })
  it('is nothing when only the order of keys moved, and everything against no such file', () => {
    const c = compareMeaning(workflow('jobs:\n  a: { b: 1, c: [1, { d: 2 }] }\n'), workflow('jobs:\n  a: { c: [1, { d: 2 }], b: 1 }\n'))
    expect([c.changed.size, c.added.size, c.removed.size]).toEqual([0, 0, 0])
    expect(compareMeaning(null, now).added.size).toBe(3)
  })
})

describe('the drawing’s text', () => {
  it('holds nothing of the file’s as syntax', () => {
    expect(labelText('a"]; <b>x</b> `*#1')).not.toMatch(/["\]<>`*]/)
    const m = workflow('jobs:\n  "x\\"] --> y": { name: "</b><script>", needs: "%%{init: {}}%%" }\n')
    const text = flowText(m, paint, null, new Set())
    expect(text.split('\n')[1]).toMatch(/^n0\["<b>[^<>"]*<\/b><br\/>[^<>"]*"\]$/)
    expect(text).not.toContain('init:')
    expect(text).toContain('class n1 absent')
  })
  it('cuts a long line', () => {
    const m = workflow(`jobs:\n  a: { if: ${'x'.repeat(200)} }\n`)
    expect([...m.boxes[0].lines[0]]).toHaveLength(44)
  })
  it('paints what the search finds', () => {
    const m = compose('services:\n  db: { image: postgres }\n  web: { image: nginx }\n')
    expect([...boxesMatching(m, 'POST')]).toEqual(['db'])
    expect(boxesMatching(m, ' ').size).toBe(0)
    expect(flowText(m, paint, null, new Set(['web']))).toContain('class n1 match')
  })
})
