// When the CI check passes, warns and fails. Run with: node --test "scripts/*.test.mjs"
import assert from 'node:assert/strict'
import test from 'node:test'
import { verdict } from './ci-result.mjs'

const needs = (over = {}) => Object.fromEntries(Object.entries({ changes: 'success', wails: 'success', frontend: 'success', browser: 'success', go: 'success', rhel: 'success', ...over }).map(([k, result]) => [k, { result, outputs: {} }]))
const go = (os, conclusion = 'success', more = {}) => ({ name: `Go (${os})`, conclusion, steps: [{}, {}], ...more })
const others = [go('windows-latest'), go('ubuntu-24.04'), { name: 'Browser (webkit)', conclusion: 'success', steps: [{}] }]
const noRunner = go('macos-latest', 'cancelled', { steps: [], messages: ['The job was not acquired by Runner of type hosted even after multiple attempts'] })

test('a run where everything passed or was skipped passes, with nothing to say', () => {
  assert.deepEqual(verdict(needs(), [...others, go('macos-latest')]), { failures: [], warnings: [] })
  assert.deepEqual(verdict(needs({ go: 'skipped', browser: 'skipped' }), []), { failures: [], warnings: [] })
})

test('a macOS job that never got a runner is a warning, however GitHub sums the matrix up', () => {
  for (const result of ['abandoned', 'cancelled', 'failure', 'success']) {
    const got = verdict(needs({ go: result }), [...others, noRunner])
    assert.deepEqual(got.failures, [], result)
    assert.equal(got.warnings.length, 1, result)
  }
})

test('a macOS job that ran and failed fails the run, even when needs says success', () => {
  for (const result of ['failure', 'success']) assert.deepEqual(verdict(needs({ go: result }), [...others, go('macos-latest', 'failure')]).failures, ['Go (macos-latest): failure'])
})

test('a macOS job cancelled for any other reason fails the run', () => {
  assert.equal(verdict(needs({ go: 'cancelled' }), [...others, go('macos-latest', 'cancelled', { steps: [], messages: ['The run was canceled by @someone.'] })]).failures.length, 1)
  assert.equal(verdict(needs({ go: 'cancelled' }), [...others, go('macos-latest', 'cancelled', { messages: noRunner.messages })]).failures.length, 1)
})

test('a missing macOS runner excuses nothing else', () => {
  assert.deepEqual(verdict(needs({ go: 'abandoned' }), [go('windows-latest', 'failure'), go('ubuntu-24.04'), noRunner]).failures, ['Go (windows-latest): failure'])
  assert.deepEqual(verdict(needs({ go: 'abandoned', browser: 'failure' }), [...others, noRunner]).failures, ['browser: failure'])
  assert.deepEqual(verdict(needs({ changes: 'abandoned', go: 'skipped' }), []).failures, ['changes: abandoned'])
  const windows = { ...noRunner, name: 'Go (windows-latest)' }
  assert.equal(verdict(needs({ go: 'abandoned' }), [windows, go('ubuntu-24.04'), go('macos-latest')]).failures.length, 1)
})

test('a result no job explains fails the run', () => {
  assert.deepEqual(verdict(needs({ go: 'abandoned' }), [...others, go('macos-latest')]).failures, ['go: abandoned'])
  assert.equal(verdict(needs(), []).failures.length, 1)
})
