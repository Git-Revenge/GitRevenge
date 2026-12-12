// Builds Git Revenge as it ships, into build/bin, for the system it runs on. Wails 3 leaves
// this to each project (its own Taskfile, which we don't use), so this does what `wails build`
// did under Wails 2. Run it from anywhere, after npm ci in frontend/:
//
//   node scripts/build.mjs [--version 1.3.0] [--installer]
//   node scripts/build.mjs --version 1.3.0 --installer-only
//
// - Windows: build/bin/gitrevenge.exe, with its icon, version information and manifest.
//   --installer also makes the NSIS installer, build/bin/gitrevenge-amd64-installer.exe.
//   --installer-only makes the installer again from the exe already built: the release
//   workflow does that to sign, because project.nsi signs as it packs.
// - macOS: build/bin/gitrevenge.app, one binary for Apple silicon and Intel.
// - Linux: build/bin/gitrevenge, against GTK 3 and WebKitGTK 4.1.
//
// --version stamps the app (internal/version) and its metadata; without it, the version in
// internal/version is used. The tags are `production` and build/tags.

import fs from 'node:fs'
import path from 'node:path'
import { appInfo, fill, installerDefines, root, run, windowsResources } from './appinfo.mjs'

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const versionArg = option('--version')
const info = appInfo(versionArg)
const log = (msg) => console.log(`[build] ${msg}`)
const bin = path.join(root, 'build', 'bin')

const platform = process.platform
const tags = [platform === 'linux' ? 'gtk3' : '', 'production', fs.readFileSync(path.join(root, 'build', 'tags'), 'utf8').trim()].filter(Boolean).join(',')
const ldflags = ['-s', '-w']
if (versionArg) ldflags.push(`-X github.com/git-revenge/gitrevenge/internal/version.Version=${versionArg}`)
if (platform === 'win32') ldflags.push('-H windowsgui')

function goBuild(out, env = {}) {
  run('go', ['build', '-trimpath', '-tags', tags, '-ldflags', ldflags.join(' '), '-o', out, '.'], { env: { ...process.env, ...env } })
}

function installer() {
  const exe = path.join(bin, `${info.name}.exe`)
  if (!fs.existsSync(exe)) throw new Error(`${exe} isn't built yet`)
  log('making the installer')
  // The installer carries Microsoft's WebView2 bootstrapper, for a Windows without WebView2.
  run('wails3', ['generate', 'webview2bootstrapper', '-dir', 'build/windows/installer/tmp'])
  const defines = Object.entries({ ...installerDefines(info), ARG_WAILS_AMD64_BINARY: exe }).map(([k, v]) => `-D${k}=${v}`)
  run('makensis', [...defines, 'project.nsi'], { cwd: path.join(root, 'build', 'windows', 'installer') })
}

if (flag('--installer-only')) {
  installer()
  process.exit(0)
}

log(`Git Revenge ${info.version}`)
fs.rmSync(bin, { recursive: true, force: true })
fs.mkdirSync(bin, { recursive: true })
log('building the frontend')
run('npm', ['run', 'build'], { cwd: path.join(root, 'frontend'), shell: platform === 'win32' })

if (platform === 'win32') {
  log('writing the icon, version information and manifest')
  windowsResources(info, 'amd64')
  log('building the app')
  goBuild(path.join(bin, `${info.name}.exe`), { GOARCH: 'amd64' })
  if (flag('--installer')) installer()
} else if (platform === 'darwin') {
  // Go itself needs macOS 13 (Wails 3 needs 12); the C parts are built for the same. cgo is off by
  // default for the architecture the runner isn't, so it's asked for.
  const target = { CGO_ENABLED: '1', MACOSX_DEPLOYMENT_TARGET: info.macosMinimum, CGO_CFLAGS: `-mmacosx-version-min=${info.macosMinimum}`, CGO_LDFLAGS: `-mmacosx-version-min=${info.macosMinimum}` }
  const parts = []
  for (const arch of ['arm64', 'amd64']) {
    log(`building the app for ${arch}`)
    const out = path.join(bin, `${info.name}-${arch}`)
    goBuild(out, { GOARCH: arch, ...target })
    parts.push(out)
  }
  log('making the app bundle')
  const app = path.join(bin, `${info.name}.app`, 'Contents')
  fs.mkdirSync(path.join(app, 'MacOS'), { recursive: true })
  fs.mkdirSync(path.join(app, 'Resources'), { recursive: true })
  run('lipo', ['-create', '-output', path.join(app, 'MacOS', info.name), ...parts])
  for (const part of parts) fs.rmSync(part)
  fs.writeFileSync(path.join(app, 'Info.plist'), fill('build/darwin/Info.plist', info))
  run('wails3', ['generate', 'icons', '-input', 'build/appicon.png', '-windowsfilename', '', '-macfilename', path.join(app, 'Resources', 'iconfile.icns')])
} else {
  log('building the app')
  goBuild(path.join(bin, info.name))
}
log('done')

