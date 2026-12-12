// Runs Git Revenge in development: the Go API's bindings generated again, the app built with
// its icons, and Vite serving the frontend with hot reload. Run it from the repository root
// (run-dev.sh or run-dev.ps1 there also install the frontend's packages first):
//
//   node scripts/dev.mjs
//
// It cleans up after itself however it ends:
// - the app's window is closed: Vite stops and the runner exits;
// - the runner gets Ctrl+C or a stop signal: it closes the app's stdin, the app quits as if
//   its window were closed (so its own clean-up runs), then Vite stops;
// - the runner is killed outright: Vite goes with it (it runs in this process), and the app
//   sees its stdin close and quits the same way.
//
// GITREVENGE_DEV_PORT sets Vite's port (default 5174, beside Vite's usual 5173). Anything
// else in the environment, such as APPDATA for a separate settings folder, reaches the app.

import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = process.cwd()
const frontend = path.join(root, 'frontend')
const port = Number(process.env.GITREVENGE_DEV_PORT || 5174)
const windows = process.platform === 'win32'
const exe = path.join(root, 'build', 'bin', windows ? 'gitrevenge-dev.exe' : 'gitrevenge-dev')
const log = (msg) => console.log(`[dev] ${msg}`)

if (!fs.existsSync(path.join(root, 'wails.json')) || !fs.existsSync(path.join(frontend, 'node_modules'))) {
  console.error('Run this from the repository root, after npm ci in frontend/.')
  process.exit(2)
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' })
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed (${r.status ?? r.error})`)
}

// Wails 3 builds against GTK 4 on Linux unless told gtk3: GTK 3 and WebKitGTK 4.1 are what
// the packages depend on.
const tags = [process.platform === 'linux' ? 'gtk3' : '', fs.readFileSync(path.join(root, 'build', 'tags'), 'utf8').trim()].filter(Boolean).join(',')

// Windows: the exe's icon, version info and manifest, as a .syso the Go build links in. The
// templates in build/windows are filled from wails.json.
function windowsResources() {
  const cfg = JSON.parse(fs.readFileSync(path.join(root, 'wails.json'), 'utf8'))
  const fill = (text) =>
    text.replace(/\{\{\.Name\}\}/g, cfg.name).replace(/\{\{\.Info\.(\w+)\}\}/g, (_, k) => cfg.info?.[k[0].toLowerCase() + k.slice(1)] ?? '')
  const out = path.join(root, 'build', 'bin', 'syso')
  fs.mkdirSync(out, { recursive: true })
  const info = path.join(out, 'info.json')
  const manifest = path.join(out, 'app.manifest')
  fs.writeFileSync(info, fill(fs.readFileSync(path.join(root, 'build', 'windows', 'info.json'), 'utf8')))
  fs.writeFileSync(manifest, fill(fs.readFileSync(path.join(root, 'build', 'windows', 'wails.exe.manifest'), 'utf8')))
  run('wails3', ['generate', 'syso', '-arch', process.arch === 'arm64' ? 'arm64' : 'amd64', '-icon', 'build/windows/icon.ico', '-info', info, '-manifest', manifest, '-out', 'rsrc_windows.syso'])
}

log('generating the bindings')
run('wails3', ['generate', 'bindings', '-ts', '-i', '-names', '-silent', '-f', `-tags ${tags}`, '.'])
if (windows) {
  log('writing the Windows icon and version resource')
  windowsResources()
}
// The app embeds frontend/dist, so Go won't build without it, even though in development the
// page comes from Vite. A fresh clone has none: build it once.
if (!fs.existsSync(path.join(frontend, 'dist', 'index.html'))) {
  log('building the frontend once, for Go to embed')
  const r = spawnSync('npm', ['run', 'build'], { cwd: frontend, stdio: 'inherit', shell: windows })
  if (r.status !== 0) throw new Error(`npm run build failed (${r.status ?? r.error})`)
}
log('building the app')
run('go',['build', '-tags', tags, '-o', exe, '.'])

log(`starting Vite on 127.0.0.1:${port}`)
// 127.0.0.1, not localhost: Wails 3's proxy dials IPv4 only, and localhost can mean [::1]. Hot
// reload talks to Vite directly, not through the app's own origin.
const { createServer } = await import(pathToFileURL(path.join(frontend, 'node_modules', 'vite', 'dist', 'node', 'index.js')).href)
const vite = await createServer({
  root: frontend,
  configFile: path.join(frontend, 'vite.config.ts'),
  server: { host: '127.0.0.1', port, strictPort: true, hmr: { protocol: 'ws', host: '127.0.0.1', port, clientPort: port } },
})
await vite.listen()

log('starting the app')
const app = spawn(exe, [], {
  cwd: root,
  stdio: ['pipe', 'inherit', 'inherit'],
  env: { ...process.env, FRONTEND_DEVSERVER_URL: `http://127.0.0.1:${port}`, GITREVENGE_QUIT_ON_STDIN_EOF: '1' },
})

let stopping = false
function stop(why) {
  if (stopping) return
  stopping = true
  log(`${why}: asking the app to quit`)
  app.stdin.end()
  // If it hasn't quit in 10 s, end it.
  setTimeout(() => {
    log("the app didn't quit in time: ending it")
    app.kill()
  }, 10_000).unref()
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(sig, () => stop(sig))

app.on('exit', async (code, signal) => {
  log(`the app exited (${signal ?? code}); stopping Vite`)
  await vite.close()
  process.exit(code ?? 1)
})
