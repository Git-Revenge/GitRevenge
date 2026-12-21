// Wails comes in three parts, which have to be the same version: the Go module, its runtime
// in the frontend, and the CLI that generates the bindings and packages the app. Dependabot
// bumps the first two, each in a pull request of its own, and knows nothing of the third
// (#1343). This says where each part's version is written and whether they agree.
//
//   node scripts/wails-versions.mjs
//
// It prints every place and its version, and exits 1 when they differ. CI runs it on every
// pull request ("Wails versions agree" in ci.yml).

import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const MODULE = 'github.com/wailsapp/wails/v3'
const RUNTIME = '@wailsio/runtime'

/** The one match of pattern in text, or '' when there's none. */
const found = (text, pattern) => pattern.exec(text)?.[1] ?? ''

/** Each place a Wails version is written under root, with the version there: '' when the
 * place doesn't say, and never with a leading v. */
export function wailsVersions(root) {
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')
  const pkg = JSON.parse(read('frontend/package.json'))
  const lock = JSON.parse(read('frontend/package-lock.json'))
  const pinned = (file) => found(read(file), /^\s*WAILS_VERSION:\s*v(\S+)\s*$/m)
  return [
    { where: `go.mod (${MODULE})`, version: found(read('go.mod'), new RegExp(`^\\s*${MODULE.replaceAll('.', '\\.')}\\s+v(\\S+)`, 'm')) },
    { where: `frontend/package.json (${RUNTIME})`, version: pkg.dependencies?.[RUNTIME] ?? pkg.devDependencies?.[RUNTIME] ?? '' },
    { where: `frontend/package-lock.json (${RUNTIME})`, version: lock.packages?.[`node_modules/${RUNTIME}`]?.version ?? '' },
    { where: '.github/workflows/ci.yml (WAILS_VERSION)', version: pinned('.github/workflows/ci.yml') },
    { where: '.github/workflows/release.yml (WAILS_VERSION)', version: pinned('.github/workflows/release.yml') },
    { where: 'CONTRIBUTING.md (the install command)', version: found(read('CONTRIBUTING.md'), /wails3@v(\S+)/) },
  ]
}

/** What's wrong with those versions, in a sentence, or '' when every place has the same one.
 * A range such as ^3.1.0 counts as wrong: a part is one version, not whichever fits. */
export function disagreement(versions) {
  const missing = versions.filter((v) => !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(v.version))
  if (missing.length) return `No exact Wails version in ${missing.map((v) => v.where).join(', ')}.`
  return new Set(versions.map((v) => v.version)).size > 1 ? "Wails' parts are at different versions." : ''
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const versions = wailsVersions(root)
  const width = Math.max(...versions.map((v) => v.where.length))
  for (const v of versions) console.log(`  ${v.where.padEnd(width)}  ${v.version || '(none)'}`)
  const wrong = disagreement(versions)
  if (!wrong) return
  const fix = "They move together: bump every one of them, then run 'wails3 generate bindings -ts -i -names' with the new CLI and commit what it writes."
  console.error(`\n${wrong} ${fix}`)
  if (process.env.GITHUB_ACTIONS) console.log(`::error::${wrong} ${fix}`)
  process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
