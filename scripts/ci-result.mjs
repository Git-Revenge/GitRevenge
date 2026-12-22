// Whether a CI run passed, for the check named CI. Every job has to have passed or been skipped as
// unaffected, with one exception: GitHub sometimes has no macOS runner to give, and cancels the
// job before it starts. Nothing was tested then, so that's a warning, not a failure. A macOS job
// that ran and failed still fails the run.
//
// ci.yml runs it with NEEDS (the needs context as JSON), GITHUB_REPOSITORY, GITHUB_RUN_ID and
// GITHUB_TOKEN.
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'

/** The job that may go without a runner. */
const MAY_WAIT = 'Go (macos-latest)'
/** How GitHub says so, in an annotation on the job. */
const NO_RUNNER = /not acquired by Runner/i

const fine = (result) => result === 'success' || result === 'skipped'

/** What's wrong with a run, and what's only worth a warning. needs is ci.yml's needs context,
 * jobs the run's jobs from GitHub's API, each cancelled one with its annotations' messages. */
export function verdict(needs, jobs) {
  const failures = []
  const warnings = []
  let excused = false
  // The jobs of the go matrix by themselves: needs has one result for all of them, and
  // continue-on-error can hide a failed one from it.
  const go = jobs.filter((j) => /^Go \((windows|macos|ubuntu)-/.test(j.name))
  for (const j of go) {
    if (fine(j.conclusion)) continue
    if (j.name === MAY_WAIT && j.conclusion === 'cancelled' && !j.steps?.length && j.messages?.some((m) => NO_RUNNER.test(m))) {
      excused = true
      warnings.push(`${j.name} never ran: GitHub had no runner for it. Nothing was tested on macOS.`)
    } else failures.push(`${j.name}: ${j.conclusion ?? 'not finished'}`)
  }
  for (const [name, { result }] of Object.entries(needs)) {
    if (fine(result) && !(name === 'go' && result === 'success' && !go.length)) continue
    // The matrix's own jobs say what went wrong; a result they don't explain is a failure.
    if (name === 'go' && (excused || failures.length)) continue
    failures.push(`${name}: ${fine(result) ? 'its jobs are missing from the run' : result}`)
  }
  return { failures, warnings }
}

async function main() {
  const { NEEDS, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_TOKEN, GITHUB_STEP_SUMMARY, GITHUB_API_URL = 'https://api.github.com' } = process.env
  const get = async (path) => {
    const res = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/${path}`, { headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: 'application/vnd.github+json' } })
    if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`)
    return res.json()
  }
  const { jobs } = await get(`actions/runs/${GITHUB_RUN_ID}/jobs?per_page=100`)
  for (const j of jobs) {
    console.log(`${j.name}: ${j.conclusion ?? j.status}`)
    if (j.conclusion === 'cancelled') j.messages = (await get(`check-runs/${j.id}/annotations`)).map((a) => a.message)
  }
  const { failures, warnings } = verdict(JSON.parse(NEEDS), jobs)
  for (const w of warnings) console.log(`::warning title=Not tested on macOS::${w}`)
  for (const f of failures) console.log(`::error title=CI::${f}`)
  if (GITHUB_STEP_SUMMARY) fs.appendFileSync(GITHUB_STEP_SUMMARY, [...failures.map((f) => `- ❌ ${f}`), ...warnings.map((w) => `- ⚠️ ${w}`)].join('\n') + '\n')
  if (failures.length) process.exitCode = 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main()
