// What the app says about itself outside its code (its name, version, company and copyright),
// and the files built from it: the Windows resources, the macOS Info.plist, the installer's
// defines. build/app.json holds the details; the version comes from the release tag, or from
// internal/version when there's none.

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', ...opts })
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed (${r.status ?? r.error})`)
}

/** The version in internal/version, as a build without a tag reports it: 1.2.4-dev. */
export function sourceVersion() {
  const src = fs.readFileSync(path.join(root, 'internal', 'version', 'version.go'), 'utf8')
  const m = src.match(/var Version = "([^"]+)"/)
  if (!m) throw new Error('no Version in internal/version/version.go')
  return m[1]
}

/** build/app.json with the version added. Windows and macOS want a version of numbers only,
 * so fileVersion drops any pre-release part: 1.3.0-rc.1 is 1.3.0 there. */
export function appInfo(version = sourceVersion()) {
  const info = JSON.parse(fs.readFileSync(path.join(root, 'build', 'app.json'), 'utf8'))
  const fileVersion = version.split('-')[0]
  if (!/^\d+\.\d+\.\d+$/.test(fileVersion)) throw new Error(`version ${version} isn't semver`)
  return { ...info, version, fileVersion }
}

/** A template from build/ with each {{key}} replaced by that key of info. */
export function fill(template, info) {
  const text = fs.readFileSync(path.join(root, template), 'utf8')
  return text.replace(/\{\{(\w+)\}\}/g, (whole, key) => {
    if (!(key in info)) throw new Error(`${template}: nothing for ${whole}`)
    return String(info[key])
  })
}

/** Windows: the exe's icon, version information and manifest, as a .syso that the Go build
 * links in. The icon is resource 3, the one Wails 3's window loads. */
export function windowsResources(info, arch) {
  const out = path.join(root, 'build', 'bin', 'resources')
  fs.mkdirSync(out, { recursive: true })
  const infoFile = path.join(out, 'info.json')
  const manifest = path.join(out, `${info.name}.exe.manifest`)
  fs.writeFileSync(infoFile, fill('build/windows/info.json', info))
  fs.writeFileSync(manifest, fill('build/windows/gitrevenge.exe.manifest', info))
  // rsrc_windows_<arch>.syso: Go links it into a build for that platform only. Any other one,
  // such as rsrc_windows.syso from an older dev runner, would be linked in as well.
  for (const old of fs.readdirSync(root).filter((f) => /^rsrc_windows.*\.syso$/.test(f))) fs.rmSync(path.join(root, old))
  run('wails3', ['generate', 'syso', '-arch', arch, '-icon', 'build/windows/icon.ico', '-info', infoFile, '-manifest', manifest, '-out', `rsrc_windows_${arch}.syso`])
}

/** The defines the NSIS installer takes (see build/windows/installer/wails_tools.nsh). */
export function installerDefines(info) {
  return {
    INFO_PROJECTNAME: info.name,
    INFO_COMPANYNAME: info.companyName,
    INFO_PRODUCTNAME: info.productName,
    INFO_PRODUCTVERSION: info.fileVersion,
    INFO_COPYRIGHT: info.copyright,
  }
}
