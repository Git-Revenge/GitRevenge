// Wails' parts stay at one version (#1343). Run with: node --test "scripts/*.test.mjs"
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { root } from './appinfo.mjs'
import { disagreement, wailsVersions } from './wails-versions.mjs'

/** A folder holding the six files, each saying the version given for it. */
function project(t, { mod = '3.1.0', pkg = '3.1.0', lock = '3.1.0', ci = '3.1.0', release = '3.1.0', docs = '3.1.0' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wails-versions-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    fs.writeFileSync(path.join(dir, file), text)
  }
  write('go.mod', `module example\n\ngo 1.27\n\nrequire (\n\tgithub.com/other/thing v1.2.3\n\tgithub.com/wailsapp/wails/v3 v${mod}\n)\n`)
  write('frontend/package.json', JSON.stringify({ dependencies: { '@wailsio/runtime': pkg, svelte: '^5.0.0' } }))
  write('frontend/package-lock.json', JSON.stringify({ packages: { 'node_modules/@wailsio/runtime': { version: lock } } }))
  write('.github/workflows/ci.yml', `name: CI\nenv:\n  WAILS_VERSION: v${ci}\njobs: {}\n`)
  write('.github/workflows/release.yml', `name: Release\nenv:\n  WAILS_VERSION: v${release}\n  NFPM_VERSION: v2.48.0\n`)
  write('CONTRIBUTING.md', `Install the CLI:\n\n\`\`\`sh\ngo install github.com/wailsapp/wails/v3/cmd/wails3@v${docs}\n\`\`\`\n`)
  return dir
}

test('every place a Wails version is written is read', (t) => {
  const versions = wailsVersions(project(t, { mod: '3.1.1', pkg: '3.1.2', lock: '3.1.3', ci: '3.1.4', release: '3.1.5', docs: '3.2.0-nightly.20261216' }))
  assert.deepEqual(
    versions.map((v) => v.version),
    ['3.1.1', '3.1.2', '3.1.3', '3.1.4', '3.1.5', '3.2.0-nightly.20261216'],
  )
})

test('one version everywhere is fine', (t) => {
  assert.equal(disagreement(wailsVersions(project(t))), '')
})

test('a bump of one part alone is refused, whichever part', (t) => {
  for (const part of ['mod', 'pkg', 'lock', 'ci', 'release', 'docs']) {
    assert.match(disagreement(wailsVersions(project(t, { [part]: '3.1.1' }))), /different versions/, part)
  }
})

test('a range is not a version', (t) => {
  assert.match(disagreement(wailsVersions(project(t, { pkg: '^3.1.0' }))), /No exact Wails version in frontend\/package\.json/)
})

test('a place that stops saying is noticed', (t) => {
  const dir = project(t)
  fs.writeFileSync(path.join(dir, '.github/workflows/release.yml'), 'name: Release\n')
  assert.match(disagreement(wailsVersions(dir)), /No exact Wails version in \.github\/workflows\/release\.yml/)
})

test("this repository's Wails parts agree", () => {
  const versions = wailsVersions(root)
  assert.equal(disagreement(versions), '', JSON.stringify(versions, null, 1))
})
