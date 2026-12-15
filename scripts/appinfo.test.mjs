// The version a build without a release tag gets (#1325). Run with: node --test "scripts/*.test.mjs"
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { appInfo, devVersion, nextDevVersion, root, sourceVersion } from './appinfo.mjs'

test('the version after a release is its next patch, as a pre-release', () => {
  assert.equal(nextDevVersion('v1.3.0'), '1.3.1-dev')
  assert.equal(nextDevVersion('v1.2.9\n'), '1.2.10-dev')
  assert.equal(nextDevVersion('v2.0.0'), '2.0.1-dev')
})

test('only a release tag has a version after it', () => {
  for (const tag of ['', 'v1.4.0-rc.1', '1.3.0', 'v1.3', 'v1.3.0.1', 'nightly']) assert.equal(nextDevVersion(tag), null, tag)
})

test('a build without a tag says the version after the latest release it comes from', () => {
  const got = devVersion()
  const r = spawnSync('git', ['describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*', '--exclude', 'v*-*'], { cwd: root, encoding: 'utf8' })
  // A clone without the tags, such as a shallow one, gets internal/version's instead.
  assert.equal(got, r.status === 0 ? nextDevVersion(r.stdout) : sourceVersion())
  assert.match(got, /^\d+\.\d+\.\d+-dev$/)
  assert.equal(appInfo().version, got)
  assert.equal(appInfo().fileVersion, got.split('-')[0])
})
