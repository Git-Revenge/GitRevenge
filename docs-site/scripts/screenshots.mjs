// Takes the docs' screenshots and animations from the running app.
//
// The app runs in development (scripts/dev.mjs) with WebView2's debugging port open. This
// attaches Puppeteer to its window, resets the demo repository before each scene, and writes
// WebP files to docs/img/: stills in a light and a dark version, and animations as animated
// WebP. Wails 3 has no bridge for a separate browser, so the shots are of the app's own window,
// sized and coloured through the debugging protocol.
//
// To run it (Windows; the paths are what the screenshots show):
//
//   1. Map a drive to an empty folder. Git resolves a mapped drive, so some shots show the
//      real path: keep it short.
//        subst T: A:\demo
//   2. Build the demo once, so its global git config exists. The script lives in
//      https://github.com/Git-Revenge/demo-repos; this uses the tag DEMO_REPOS_TAG names:
//        curl -fsSL https://github.com/Git-Revenge/demo-repos/releases/download/v3.1.0/demo-repo.sh -o demo-repo.sh
//        bash demo-repo.sh /t/
//   3. Point the app's settings at a scratch folder and its global git config at the demo's,
//      so your own repositories and config stay out of the shots, and start it from the
//      repository root with its debugging port open:
//        $env:APPDATA = "C:\some\scratch\appdata"; $env:GIT_CONFIG_GLOBAL = "T:\gitconfig"
//        $env:GITREVENGE_DEBUG_PORT = 9333; node scripts/dev.mjs
//      To keep your everyday run-dev going, start this one from a git worktree with another
//      GITREVENGE_DEV_PORT and GITREVENGE_DEBUG_PORT, and set APP_DEBUG to match. The Remotes
//      scenes edit the app's fetch times, which it keeps under LOCALAPPDATA: give the app and
//      this script the same one (see Remotes below).
//   4. From docs-site/:
//        node scripts/screenshots.mjs [scene ...]
//
// Each scene closes every tab and removes recent repositories, so it would wreck a session you
// use. It refuses to run unless the app's global config is the demo's, which step 3 sets.
//
// It needs Git Bash, ffmpeg and ImageMagick (magick). BASH_EXE, APP_DEBUG and DEMO override
// where bash is, the app's debugging address (http://127.0.0.1:9333), and the demo folder.
// DEMO_SCRIPT runs a local demo-repo.sh instead of the pinned one, to try a change to
// demo-repos before it's tagged.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const here = path.dirname(fileURLToPath(import.meta.url))
const out = path.resolve(here, '../../docs/img')
// Two runs at once, against two instances of the app, need a folder each: set SHOTS_WORK.
const work = process.env.SHOTS_WORK ?? path.join(tmpdir(), 'gitrevenge-shots')
const APP_DEBUG = process.env.APP_DEBUG ?? 'http://127.0.0.1:9333'
const DEMO = process.env.DEMO ?? 'T:\\'
// Git's bash, not WSL's, which is also on PATH as bash.exe.
const BASH = process.env.BASH_EXE ?? 'C:\\Program Files\\Git\\bin\\bash.exe'
const REPO = path.win32.join(DEMO, 'tidewater')
// The demo-repos release the docs' pictures are built from (its semver says when a move
// changes them; see its README). Moving it means retaking them.
const DEMO_REPOS_TAG = 'v3.1.0'
const WIDTH = 1280
const HEIGHT = 800

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Runs a program, and on failure says what it printed. */
function run(file, args) {
  try {
    return execFileSync(file, args, { stdio: 'pipe', encoding: 'utf8' })
  } catch (e) {
    throw new Error(`${path.basename(file)} ${args.join(' ')}: ${e.stderr || e.message}`)
  }
}

// ── The demo repository and the app's session ─────────────────────────────────────────

/** The demo-repo.sh to run: DEMO_SCRIPT, or the pinned release, downloaded once and kept. */
async function demoScript() {
  if (process.env.DEMO_SCRIPT) return process.env.DEMO_SCRIPT
  const file = path.join(tmpdir(), 'gitrevenge-demo-repos', DEMO_REPOS_TAG, 'demo-repo.sh')
  if (existsSync(file)) return file
  const url = `https://github.com/Git-Revenge/demo-repos/releases/download/${DEMO_REPOS_TAG}/demo-repo.sh`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(`${file}.part`, await res.text())
  renameSync(`${file}.part`, file)
  return file
}

/** Closes every tab, rebuilds the demo repositories, and opens the ones named. With clean,
 * tidewater's uncommitted changes are dropped first; with branch, that branch is checked out. */
async function reset(page, open = ['tidewater'], { clean = false, branch, remotes = false, then, look = {} } = {}) {
  await page.evaluate(async (look) => {
    // Tabs that aren't repositories stay open across a reload.
    const pause = (ms) => new Promise((r) => setTimeout(r, ms))
    for (const name of ['Insights', 'Git Config', 'Ignore rules', 'People']) {
      const close = document.querySelector(`[aria-label="Close ${name}"]`)
      if (!close) continue
      close.click()
      await pause(300)
      ;[...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.includes('Discard'))?.click()
      await pause(300)
    }
    const st = await window.go.app.App.RestoreSession()
    for (const t of st?.tabs ?? []) await window.go.app.App.CloseRepo(t.path)
    await window.go.app.App.SetActiveRepo('')
    // A scene of an experimental view leaves it showing and switched on: every other scene is
    // of the rows, with the experimental views off as they are by default.
    await window.go.app.App.SetGraphView('')
    await window.go.app.App.SetGraphDensity('')
    // The fonts, sizes and code colours go back as they come, unless the scene asks for others
    // (look): Ink, following the window's theme (#1131), in the Ink theme (#1148).
    const prefs = await window.go.app.App.Preferences()
    await window.go.app.App.SetPreferences({ ...prefs, experimentalViews: [], textSize: 100, codeSize: 13, uiFont: '', codeFont: '', uiTheme: '', codeTheme: '', codeGround: '', helpMarks: true, ...look })
  }, look)
  // Git processes the app started can hold the folder for a moment after the tab closes.
  for (let tries = 1; ; tries++) {
    try {
      run(BASH, [await demoScript(), DEMO.replace(/\\/g, '/')])
      break
    } catch (e) {
      if (tries === 8 || !/busy|denied/i.test(e.message)) throw e
      await sleep(1500)
    }
  }
  if (clean) run('git', ['-C', REPO, 'reset', '-q', '--hard'])
  if (branch) run('git', ['-C', REPO, 'checkout', '-q', branch])
  if (remotes) addRemotes()
  // Anything else done to the demo from the command line, before the app opens it.
  if (then) then()
  // Only the demo repositories belong on the start page, and it should look lived in: all
  // three recent, and a group in a known order. tidewater is opened last, to lead the list.
  await page.evaluate(async (demo) => {
    const A = window.go.app.App
    for (const r of (await A.RecentRepos()) ?? []) await A.RemoveRecentRepo(r.path)
    for (const name of ['Harbour team', 'Field notes']) await A.GroupAction('delete', [name]).catch(() => {})
    await A.GroupAction('create', ['Harbour team'])
    for (const name of ['tidewater', 'harbour-api', 'tide-tables']) await A.GroupAction('add', ['Harbour team', `${demo}${name}`])
    for (const name of ['tide-tables', 'harbour-api', 'tidewater']) {
      const tab = await A.OpenRepo(`${demo}${name}`)
      await A.CloseRepo(tab.path)
    }
    // The sidebar remembers its panel, filter and sort for each repository, and a diff the
    // layout it was last shown in.
    // So does a smart filter its mode, and the Smart filters panel that it has offered a pin.
    for (const key of Object.keys(localStorage)) if (/^gitrevenge\.(sidebar|rightPanel|filterMode|pinOffer|helpNote):/.test(key)) localStorage.removeItem(key)
    localStorage.removeItem('gitrevenge.diffLayout')
    localStorage.removeItem('gitrevenge.renderPreviews')
    localStorage.removeItem('gitrevenge.dataView')
  }, DEMO)
  for (const name of open) {
    await page.evaluate((p) => window.go.app.App.OpenRepo(p), path.win32.join(DEMO, name))
  }
  await page.evaluate((p) => window.go.app.App.SetActiveRepo(p), open.length ? path.win32.join(DEMO, open[0]) : '')
  await page.reload({ waitUntil: 'networkidle0' })
  await overlay(page)
  if (open.length) {
    const loaded = () => !!document.querySelector('.row.ref') && !document.body.innerText.includes('Loading history')
    await page.waitForSelector('.scroller')
    try {
      await untilSettled(page, loaded)
    } catch {
      // Background work from the scene before (Insights' trial merges) can still be reading the
      // old folder as it's rebuilt, and the tab then opens without its branches. Open it afresh.
      await page.evaluate(async (paths) => {
        const A = window.go.app.App
        for (const t of (await A.RestoreSession())?.tabs ?? []) await A.CloseRepo(t.path)
        for (const p of paths) await A.OpenRepo(p)
        await A.SetActiveRepo(paths[0])
      }, open.map((name) => path.win32.join(DEMO, name)))
      await page.reload({ waitUntil: 'networkidle0' })
      await overlay(page)
      await page.waitForSelector('.scroller')
      await untilSettled(page, loaded)
    }
  }
  await sleep(800)
}

// ── What a viewer sees in an animation: a cursor, clicks and keys ─────────────────────

/** Adds a pointer that follows the mouse, a ring on each click, and a caption for keys. */
async function overlay(page) {
  // A build older than the newest release says so in a banner, some seconds after each start,
  // which can be the middle of a recording. It's kept off the page altogether.
  await page.evaluate(() => {
    if (document.getElementById('demo-no-update')) return
    const css = document.createElement('style')
    css.id = 'demo-no-update'
    css.textContent = '.banner.notice { display: none !important; }'
    document.head.append(css)
  })
  await page.evaluate(() => {
    if (document.getElementById('demo-cursor')) return
    const css = document.createElement('style')
    css.textContent = `
      #demo-cursor { position: fixed; z-index: 99999; pointer-events: none; width: 22px; height: 22px;
        left: -40px; top: -40px; transition: transform 80ms; }
      #demo-cursor.down { transform: scale(0.85); }
      .demo-ring { position: fixed; z-index: 99998; pointer-events: none; width: 36px; height: 36px;
        margin: -18px 0 0 -18px; border-radius: 50%; border: 3px solid #cb0162; opacity: 0.9;
        animation: demo-ring 450ms ease-out forwards; }
      @keyframes demo-ring { to { transform: scale(1.8); opacity: 0; } }
      #demo-keys { position: fixed; z-index: 99999; left: 50%; bottom: 48px; transform: translateX(-50%);
        display: none; gap: 6px; padding: 10px 14px; border-radius: 10px; background: rgba(26, 22, 20, 0.88);
        box-shadow: 0 8px 30px rgba(0, 0, 0, 0.3); font: 600 18px 'JetBrains Mono', ui-monospace, monospace; }
      #demo-keys kbd { color: #f4ecdd; background: #3a322e; border: 1px solid #5a4f48; border-bottom-width: 3px;
        border-radius: 6px; padding: 3px 10px; font: inherit; }`
    document.head.append(css)
    const cursor = document.createElement('div')
    cursor.id = 'demo-cursor'
    cursor.innerHTML =
      '<svg viewBox="0 0 22 22" width="22" height="22"><path d="M3 2 L3 18 L7.5 13.8 L10.6 20.6 L13.4 19.4 L10.3 12.7 L16.5 12.4 Z" fill="#1a1614" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>'
    const keys = document.createElement('div')
    keys.id = 'demo-keys'
    document.body.append(cursor, keys)
    addEventListener('mousemove', (e) => {
      cursor.style.left = `${e.clientX - 3}px`
      cursor.style.top = `${e.clientY - 2}px`
    }, true)
    addEventListener('mousedown', (e) => {
      cursor.classList.add('down')
      const ring = document.createElement('div')
      ring.className = 'demo-ring'
      ring.style.left = `${e.clientX}px`
      ring.style.top = `${e.clientY}px`
      document.body.append(ring)
      setTimeout(() => ring.remove(), 500)
    }, true)
    addEventListener('mouseup', () => cursor.classList.remove('down'), true)
  })
}

/** Hides the cursor, for stills. */
const hideCursor = (page) => page.evaluate(() => document.getElementById('demo-cursor')?.style.setProperty('left', '-40px'))

/** Shows keys being pressed, such as "Ctrl+K", while pressing them. */
async function keys(page, combo, { hold = 900 } = {}) {
  const parts = combo.split('+')
  await page.evaluate((parts) => {
    const k = document.getElementById('demo-keys')
    k.innerHTML = parts.map((p) => `<kbd>${p}</kbd>`).join('')
    k.style.display = 'flex'
  }, parts)
  const names = parts.map((p) => ({ Ctrl: 'Control', Esc: 'Escape' })[p] ?? p)
  for (const n of names.slice(0, -1)) await page.keyboard.down(n)
  await page.keyboard.press(names.at(-1))
  for (const n of names.slice(0, -1).reverse()) await page.keyboard.up(n)
  await sleep(hold)
  await page.evaluate(() => (document.getElementById('demo-keys').style.display = 'none'))
}

let mouse = { x: WIDTH / 2, y: HEIGHT / 2 }

/** Moves the pointer to x, y in a smooth, human-looking path. */
async function glide(page, x, y, ms = 450) {
  const steps = Math.max(8, Math.round(ms / 16))
  const from = { ...mouse }
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2
    await page.mouse.move(from.x + (x - from.x) * e, from.y + (y - from.y) * e)
    await sleep(ms / steps)
  }
  mouse = { x, y }
}

/** The middle of the first element matching selector. */
async function centre(page, selector) {
  const el = await page.waitForSelector(selector, { visible: true })
  const box = await el.boundingBox()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Glides to an element and clicks it. */
async function click(page, selector, { button = 'left', pause = 350, offset } = {}) {
  const c = await centre(page, selector)
  const x = c.x + (offset?.x ?? 0)
  const y = c.y + (offset?.y ?? 0)
  await glide(page, x, y)
  await page.mouse.click(x, y, { button })
  await sleep(pause)
}

/** Glides to a point and clicks it. */
async function clickAt(page, x, y, { button = 'left', pause = 350, count = 1 } = {}) {
  await glide(page, x, y)
  await page.mouse.click(x, y, { button, count })
  await sleep(pause)
}

/** Types like a person: one key at a time. */
async function type(page, text, delay = 45) {
  await page.keyboard.type(text, { delay })
}

/** A file's row in a list of files, which shows its name under its folder's heading. */
const file = (name) => `::-p-xpath(//button[@data-file-row][contains(normalize-space(.), ${JSON.stringify(path.posix.basename(name))})])`

/** Shows the files of the selected commit. In a narrow panel they're behind a tab. */
async function showFiles(p) {
  // The details panel draws its tabs a moment after the commit is selected: wait for them.
  const tab = await p.waitForSelector(`::-p-xpath(//button[@role='tab'][normalize-space(.)='Files'])`, { timeout: 5000 }).catch(() => null)
  if (tab) await click(p, `::-p-xpath(//button[@role='tab'][normalize-space(.)='Files'])`, { pause: 400 })
}

/** A button, link or menu item whose text contains text. */
const byText = (text, tag = '*') =>
  `::-p-xpath(//${tag}[(self::button or self::a or @role='menuitem' or self::summary) and contains(normalize-space(.), ${JSON.stringify(text)})])`

// ── The commit graph ──────────────────────────────────────────────────────────────────

/** Where the commit with this subject is on screen: the middle of its row. Rows differ in
 * height, so the commit is selected by searching, and its row's action card says where it is. */
async function rowOf(page, subject) {
  await selectCommit(page, subject)
  const card = await (await page.waitForSelector('.row-actions', { visible: true })).boundingBox()
  const s = await (await page.$('.scroller')).boundingBox()
  return { x: s.x + Math.min(s.width / 2, 360), y: card.y + card.height / 2 }
}

/** A branch's row in the sidebar, by the name it shows there: the part after its folder. */
const sidebarRef = (name) =>
  `::-p-xpath(//div[contains(@class,'row') and contains(@class,'ref')][.//span[contains(@class,'name') and normalize-space(.)='${name}']])`

/** Selects the commit whose subject is given, by searching for it. */
async function selectCommit(page, subject) {
  const box = await page.waitForSelector('::-p-aria(Search commits)')
  await box.click({ count: 3 })
  await page.keyboard.type(subject)
  await page.keyboard.press('Enter')
  await sleep(700)
  await page.keyboard.press('Escape')
  await sleep(300)
}

// ── Output ────────────────────────────────────────────────────────────────────────────

async function setTheme(page, theme) {
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }])
  await sleep(250)
}

/** Saves the page (or clip, a box in CSS pixels) as docs/img/<name>-<theme>.webp. */
async function still(page, name, theme, clip) {
  // Out of the way, so nothing is left looking hovered.
  await page.mouse.move(WIDTH - 2, HEIGHT - 2)
  await hideCursor(page)
  await sleep(150)
  // Headless Chrome paints on demand, so a screenshot can reuse a frame from mid-transition
  // (a row still fading from its hover). Two animation frames make it paint the page as it is.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  const png = path.join(work, `${name}-${theme}.png`)
  await page.screenshot({ path: png, clip })
  execFileSync('magick', [png, '-quality', '90', '-define', 'webp:method=6', path.join(out, `${name}-${theme}.webp`)])
  console.log(`  ${name}-${theme}.webp`)
}

/** Takes a still in both themes; prepare puts the app in the state to show. */
async function stills(page, name, prepare, clip) {
  for (const theme of ['light', 'dark']) {
    await setTheme(page, theme)
    await prepare(page)
    // A rebuild can catch git mid-read, and an error banner has no place in the docs.
    const alert = await page.$('[role=alert]')
    if (alert) throw new Error(`error on screen: ${await alert.evaluate((el) => el.innerText)}`)
    await still(page, name, theme, typeof clip === 'function' ? await clip(page) : clip)
  }
}

let cuts = null
let recording = 0

/** Runs a wait. In an animation, most of its length is cut. */
async function waiting(wait) {
  const start = Date.now()
  await wait()
  const end = Date.now()
  if (cuts && end - start > 1200) cuts.push([(start - recording + 400) / 1000, (end - recording - 400) / 1000])
}

/** Records act as docs/img/<name>-<theme>.webp, an animation, in both themes. */
async function animation(page, name, prepare, act) {
  for (const theme of ['light', 'dark']) {
    await setTheme(page, theme)
    await prepare(page)
    mouse = { x: WIDTH / 2, y: HEIGHT / 2 }
    await page.mouse.move(mouse.x, mouse.y)
    const webm = path.join(work, `${name}-${theme}.webm`)
    // A screencast only gets a frame when something repaints, and loses the last one, which
    // would be the end of what's being shown. So something always repaints: one faint pixel.
    await page.evaluate(() => {
      const dot = document.createElement('div')
      dot.id = 'shots-heartbeat'
      dot.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;z-index:99999;pointer-events:none;opacity:.01;background:#000'
      document.body.append(dot)
      window.__heartbeat = setInterval(() => (dot.style.opacity = dot.style.opacity === '0.01' ? '0.02' : '0.01'), 66)
    })
    const rec = await page.screencast({ path: webm, scale: 1 })
    cuts = []
    recording = Date.now()
    // A recorder left running by a scene that failed takes the whole run down with it.
    try {
      await sleep(600)
      await act(page)
      await sleep(1200)
    } finally {
      await rec.stop()
    }
    await page.evaluate(() => {
      clearInterval(window.__heartbeat)
      document.getElementById('shots-heartbeat')?.remove()
    })
    // Waits on git are cut, so the length of the animation doesn't depend on the machine.
    const keep = cuts.map(([a, b]) => `between(t,${a},${b})`).join('+')
    const trim = keep ? `select='not(${keep})',setpts=N/15/TB,` : ''
    cuts = null
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-vf', `fps=15,${trim}scale=${WIDTH}:-1:flags=lanczos`,
      '-loop', '0', '-c:v', 'libwebp_anim', '-quality', '75', '-compression_level', '6',
      path.join(out, `${name}-${theme}.webp`)])
    console.log(`  ${name}-${theme}.webp (animated)`)
  }
}

/** Waits for git to reach a state, by asking it, then for the app to catch up. */
async function untilGit(test) {
  await waiting(async () => {
    for (const start = Date.now(); !test(); await sleep(100)) {
      if (Date.now() - start > 90000) throw new Error(`git never reached: ${test}`)
    }
  })
}

const headOf = () => execFileSync('git', ['-C', REPO, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const operationRunning = () =>
  ['rebase-merge', 'rebase-apply', 'MERGE_HEAD'].some((name) => existsSync(path.join(REPO, '.git', name)))

/** Waits until the page has passed test for a second without a break. */
async function untilSettled(p, test = () => true) {
  const quiet = () =>
    !document.querySelector('.op') &&
    !document.body.innerText.includes('Loading…') &&
    ![...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Cancel' && !b.closest('[role=dialog]') && b.closest('.toolbar'))
  await waiting(async () => {
    const start = Date.now()
    for (let since = Date.now(); Date.now() - since < 1000; await sleep(100)) {
      if (Date.now() - start > 90000) throw new Error(`the app never settled: ${test}`)
      if (!(await p.evaluate(quiet)) || !(await p.evaluate(test))) since = Date.now()
    }
  })
}

// ── Scenes ────────────────────────────────────────────────────────────────────────────

const scenes = {}

scenes.start = (page) =>
  stills(page, 'start-page', async (p) => {
    await reset(p, [])
  })

scenes.repo = async (page) => {
  await stills(page, 'repository', async (p) => {
    await reset(p)
    await p.waitForSelector(file('src/alerts.js'))
    await sleep(500)
  })
  // The tour's copy, with numbered markers on each part of the window. Positions are in the
  // still's pixels (2560 x 1600).
  const marks = [
    [400, 45], // tabs
    [250, 1100], // sidebar
    [1057, 124], // toolbar
    [1180, 205], // working tree
    [1189, 869], // graph
    [2490, 130], // right panel
    [2377, 1174], // commit message
    [2030, 40], // command palette
  ]
  for (const theme of ['light', 'dark']) annotate('repository', theme, marks)
}

/** Writes <name>-annotated-<theme>.webp: the still with numbered rose markers at marks. */
function annotate(name, theme, marks) {
  const draw = marks.flatMap(([x, y], i) => [
    '-fill', '#cb0162', '-stroke', '#ffffff', '-strokewidth', '4', '-draw', `circle ${x},${y} ${x + 27},${y}`,
    '-fill', '#ffffff', '-stroke', 'none', '-pointsize', '32', '-annotate', `+${x - (i >= 9 ? 18 : 9)}+${y + 11}`, String(i + 1),
  ])
  run('magick', [path.join(out, `${name}-${theme}.webp`), '-font', 'Arial-Bold', ...draw, '-quality', '90',
    path.join(out, `${name}-annotated-${theme}.webp`)])
  console.log(`  ${name}-annotated-${theme}.webp`)
}

scenes.details = (page) =>
  stills(page, 'commit-details', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await selectCommit(p, 'Predict tide height')
  })

scenes.palette = (page) =>
  stills(page, 'command-palette', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await p.keyboard.down('Control')
    await p.keyboard.press('k')
    await p.keyboard.up('Control')
    await sleep(300)
    await p.keyboard.type('pull')
    await sleep(400)
  })

scenes.diff = (page) =>
  stills(page, 'diff-unified', async (p) => {
    await reset(p)
    await click(p, file('src/alerts.js'))
    await sleep(800)
  })

/** Opens file in the commit with this subject, in a layout, with the sidebar and the panel on
 * the right put away so the diff has the room. With algorithm, the repository's
 * diff.algorithm is set to it first. */
async function commitDiff(p, subject, name, { layout = 'Unified', algorithm } = {}) {
  await reset(p, ['tidewater'], { clean: true })
  if (algorithm) run('git', ['-C', REPO, 'config', 'diff.algorithm', algorithm])
  await selectCommit(p, subject)
  await showFiles(p)
  await click(p, file(name))
  await sleep(800)
  await click(p, `::-p-xpath(//span[@aria-label='Diff layout']/button[normalize-space(.)=${JSON.stringify(layout)}])`)
  await click(p, '[aria-label="Hide the sidebar panel"]')
  await hidePanel(p)
  // A key pressed after a click shows the clicked button's focus ring.
  await p.evaluate(() => document.activeElement?.blur())
  await sleep(1000)
}

/** Reading a diff: a function renamed, and lines wrapped in a try, read as Python. */
scenes.diffCode = (page) =>
  stills(page, 'diff-code', async (p) => {
    await commitDiff(p, 'say what fetch fetches', 'scripts/check_stations.py')
    // On to the second place, so the rename and the move into the try both show.
    for (let i = 0; i < 2; i++) {
      await p.keyboard.press('F7')
      await sleep(500)
    }
  })

/** Split, with the ribbon: a change, lines added, formatting and a move. */
scenes.diffSplit = (page) =>
  stills(page, 'diff-split', (p) => commitDiff(p, 'Run the nightly check at 01:30 UTC', '.github/workflows/nightly.yml', { layout: 'Split' }))

/** A JSON file written out in full, with its formatting hidden: one change is left. */
scenes.diffHideFormatting = (page) =>
  stills(page, 'diff-hide-formatting', async (p) => {
    await commitDiff(p, 'write the limits out in full', 'data/checks.json')
    // Hide formatting is a switch, not a button.
    await click(p, 'label.switch.hide')
    await sleep(800)
  })

// The .fail rule moved above .pass and changed on the way. Myers, git's default, keeps .fail where
// it was and reads .pass as removed and added again, a rule too short to count as a move; histogram
// lines up .pass, so .fail is the move.
const MOVED_AND_CHANGED = ['Make the failing stations stand out more', 'public/checks.css', { algorithm: 'histogram' }]

scenes.diffMoved = (page) => stills(page, 'diff-moved-changed', (p) => commitDiff(p, ...MOVED_AND_CHANGED))

scenes.diffCompare = (page) =>
  stills(page, 'move-compare', async (p) => {
    await commitDiff(p, ...MOVED_AND_CHANGED)
    await click(p, byText('Compare with the original', 'button'), { pause: 1200 })
  })

/** Opens file in the commit with this subject, in the File layout, rendered. */
async function preview(p, subject, name) {
  await reset(p, ['tidewater'], { clean: true })
  await selectCommit(p, subject)
  await showFiles(p)
  await click(p, file(name))
  await sleep(700)
  await click(p, byText('File', 'button'))
  const rendered = await p.$(byText('Rendered', 'button'))
  if (rendered) await rendered.click()
  await sleep(1500)
}

scenes.csv = (page) => stills(page, 'preview-csv', (p) => preview(p, 'Add the station list as CSV', 'data/stations.csv'))
scenes.mermaid = (page) => stills(page, 'preview-mermaid', (p) => preview(p, 'Diagram how an alert travels', 'docs/alerts.mmd'))
scenes.markdown = (page) => stills(page, 'preview-markdown', (p) => preview(p, 'Document the units', 'README.md'))
scenes.json = (page) => stills(page, 'preview-json', (p) => preview(p, 'Add tidal constants', 'data/constants.json'))

/** A data file's Show as switch, set to Diagram (#1382). */
const asDiagram = `::-p-xpath(//span[@aria-label='Show as']/button[normalize-space(.)='Diagram'])`

/** Opens a data file as a diagram, with the panels either side put away first: a drawing is
 * placed to the room it has when drawn. */
async function diagram(p, subject, name) {
  await preview(p, subject, name)
  await click(p, '[aria-label="Hide the sidebar panel"]')
  await hidePanel(p)
  await click(p, asDiagram, { pause: 1500 })
  // All of it in view, then no focus ring on Fit.
  await click(p, `::-p-xpath(//button[normalize-space(.)='Fit'])`, { pause: 600 })
  await p.evaluate(() => document.activeElement?.blur())
}

/** A data file drawn as boxes of keys and values, all of it in view. */
scenes.jsonDiagram = (page) =>
  stills(page, 'preview-json-diagram', async (p) => {
    await diagram(p, 'Add tidal constants', 'data/constants.json')
    await park(p)
  })

/** What a commit changed in a workflow's data, painted (#1383): four rows, though the diff
 * shows nine lines, since quotes and the order of keys aren't data. */
scenes.yamlChanges = (page) =>
  stills(page, 'preview-yaml-changes', async (p) => {
    await diagram(p, 'Run the nightly check at 01:30 UTC', '.github/workflows/nightly.yml')
    await park(p)
  })
scenes.notebook = (page) => stills(page, 'preview-notebook', (p) => preview(p, 'Look at a week of wind', 'notebooks/wind.ipynb'))
scenes.html = (page) => stills(page, 'preview-html', (p) => preview(p, 'Add an about page', 'public/about.html'))
scenes.geojson = (page) =>
  stills(page, 'preview-geojson', async (p) => {
    await preview(p, 'Export the stations as GeoJSON', 'data/stations.geojson')
    // A feature picked from the list, so its properties show.
    const pick = await p.$(byText('Gull Point', 'button'))
    if (pick) await pick.click()
    await sleep(300)
    // Its properties are under the list: scroll down so the shapes and the properties both show.
    await p.evaluate(() => document.querySelector('.body.code-ground')?.scrollTo(0, 1e6))
    await park(p)
  })

/** Shows the graph as an experimental view, switched on for the scene. The next reset puts the
 * timeline back. */
async function experiment(p, view) {
  await p.evaluate(async (v) => {
    const A = window.go.app.App
    const prefs = await A.Preferences()
    await A.SetPreferences({ ...prefs, experimentalViews: ['horizontal', 'map'] })
    await A.SetGraphView(v)
  }, view)
  await p.reload({ waitUntil: 'networkidle0' })
  await overlay(p)
  await sleep(2500)
}

scenes.horizontal = (page) =>
  stills(page, 'view-horizontal', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await experiment(p, 'horizontal')
    await park(p)
  })

scenes.map = (page) =>
  stills(page, 'view-map', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await experiment(p, 'map')
    await hidePanel(p)
    await sleep(1000)
    await park(p)
  })

/** Hides the panel on the right, for a view that wants the room. The next reset brings it back. */
async function hidePanel(p) {
  await p.keyboard.down('Control')
  await p.keyboard.down('Alt')
  await p.keyboard.press('b')
  await p.keyboard.up('Alt')
  await p.keyboard.up('Control')
  await sleep(1500)
}

/** The selected row's wash and every row's hairline, close up. */
scenes.rowMarks = (page) =>
  stills(
    page,
    'graph-row-marks',
    async (p) => {
      await reset(p, ['tidewater'], { clean: true })
      await selectCommit(p, 'Show wind in knots')
      await park(p)
    },
    async (p) => {
      const card = await (await p.waitForSelector('.row-actions', { visible: true })).boundingBox()
      const s = await (await p.$('.scroller')).boundingBox()
      return { x: s.x, y: Math.max(s.y, card.y - 110), width: s.width, height: 234 }
    },
  )

/** The busy-repository walkthrough: from the Map to a branch, and the timeline focused on it. */
scenes.busyAnim = (page) =>
  animation(
    page,
    'busy-repository',
    async (p) => {
      await reset(p, ['tidewater'], { clean: true })
      await experiment(p, 'map')
      await hidePanel(p)
      await park(p)
    },
    async (p) => {
      await sleep(1200)
      await click(p, '.node[data-node$=":feature/offline-cache"]', { pause: 1400 })
      await click(p, byText('Focus the timeline on it', 'button'), { pause: 2400 })
      await click(p, 'button[aria-label^="Stop focusing"]', { pause: 1800 })
    },
  )

scenes.blame = (page) =>
  stills(page, 'blame', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await selectCommit(p, 'Show wind in knots')
    await showFiles(p)
    await click(p, file('src/feed.js'))
    await sleep(600)
    await click(p, byText('Blame', 'button'))
    await sleep(1200)
  })

/** Blame through time (#1084): src/alerts/sms.js at version 9 of 24, which changed one line,
 * with who wrote each line filled in. The panels step aside for the code. */
scenes.blameTrack = (page) =>
  stills(page, 'blame-track', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await selectCommit(p, 'd83efed')
    await showFiles(p)
    await click(p, file('src/alerts/sms.js'))
    await sleep(600)
    await click(p, byText('Blame', 'button'))
    await p.waitForSelector('::-p-aria(Version of the file)')
    await hidePanel(p)
    await palette(p, 'Hide the sidebar panel')
    const slider = await p.waitForSelector('::-p-aria(Version of the file)')
    await slider.focus()
    await p.keyboard.press('Home')
    for (let i = 1; i < 9; i++) await p.keyboard.press('ArrowRight')
    await untilSettled(p, () => !document.querySelector('.reading') && !!document.querySelector('.body tr.changed') && !!document.querySelector('.body td.gutter .sha'))
    await p.evaluate(() => document.activeElement?.blur())
    await park(p)
  })

scenes.dashboard = (page) =>
  stills(page, 'group-dashboard', async (p) => {
    await reset(p, [])
    await click(p, byText('Dashboard'))
    await sleep(1500)
  })

scenes.settings = (page) =>
  stills(page, 'settings', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await p.keyboard.down('Control')
    await p.keyboard.press(',')
    await p.keyboard.up('Control')
    await p.waitForSelector('nav[aria-label="Settings sections"]', { timeout: 30000 })
    // Opens at Look, where it was left; the search box has the focus, so blur it.
    await toSection(p, 'Look')
    await p.evaluate(() => document.activeElement?.blur())
    await sleep(800)
  })

/** Look's fonts and sizes, with the sample under them; code text a size up from the default, so
 * Use defaults is on (#1120). */
scenes.settingsFonts = (page) =>
  stills(page, 'settings-fonts', async (p) => {
    await reset(p, ['tidewater'], { clean: true, look: { codeSize: 15 } })
    await p.keyboard.down('Control')
    await p.keyboard.press(',')
    await p.keyboard.up('Control')
    await p.waitForSelector('nav[aria-label="Settings sections"]', { timeout: 30000 })
    await toSection(p, 'Look')
    // The Zoom row at the top, so the rows that differ from it show above the sample.
    await p.evaluate(() => {
      const row = document.querySelector('input[aria-label="Zoom"]')?.closest('.setting')
      let box = row?.parentElement
      while (box && !(box.scrollHeight > box.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
      if (row && box) box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - 12
    })
    await sleep(800)
  })

/** Look's Code colours: the families, the Ground row and the sample, in Ink following the window,
 * so Ink Paper in the light picture and Ink Parchment in the dark one (#1133). */
scenes.codeColours = (page) =>
  stills(page, 'settings-code-colours', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await p.keyboard.down('Control')
    await p.keyboard.press(',')
    await p.keyboard.up('Control')
    await p.waitForSelector('nav[aria-label="Settings sections"]', { timeout: 30000 })
    await toSection(p, 'Look')
    // The Code colours row at the top, so the families, Ground and the whole sample show.
    await p.evaluate(() => {
      const row = document.getElementById('code-theme-label')?.closest('.setting')
      let box = row?.parentElement
      while (box && !(box.scrollHeight > box.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
      if (row && box) box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - 12
      document.activeElement?.blur()
    })
    await sleep(800)
  })

/** The window in each theme (#1151): theme-<id>, a commit picked in tidewater, light and dark. */
scenes.themes = async (page) => {
  for (const [id, theme] of [['ink', ''], ['corporate', 'corporate'], ['phosphor', 'phosphor'], ['contrast', 'contrast']])
    await stills(page, `theme-${id}`, async (p) => {
      await reset(p, ['tidewater'], { clean: true, look: { uiTheme: theme } })
      await selectCommit(p, 'Predict tide height')
      await p.evaluate(() => document.activeElement?.blur())
      await sleep(800)
    })
}

/** The app with the interface text at Largest, and the code text left as it comes (#1120). */
scenes.textLargest = (page) =>
  stills(page, 'text-largest', async (p) => {
    await reset(p, ['tidewater'], { look: { textSize: 125 } })
    await click(p, file('src/alerts.js'))
    await sleep(800)
  })

/** A search in Settings, finding rows in more than one section (#1097). */
scenes.settingsSearch = (page) =>
  stills(page, 'settings-search', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await p.keyboard.down('Control')
    await p.keyboard.press(',')
    await p.keyboard.up('Control')
    await searchSettings(p, 'branch')
    await sleep(500)
  })

scenes.reflog = (page) =>
  stills(page, 'reflog', async (p) => {
    await reset(p)
    await p.keyboard.down('Control')
    await p.keyboard.press('k')
    await p.keyboard.up('Control')
    await sleep(300)
    await p.keyboard.type('reflog')
    await p.keyboard.press('Enter')
    await sleep(1000)
  })

/** Right-clicks the graph at r, a commit's row, and chooses the menu item containing text. */
async function rowMenu(p, r, text) {
  await clickAt(p, r.x, r.y, { button: 'right', pause: 500 })
  await click(p, byText(text), { pause: 700 })
}

const REBASE_FROM = 'Set the alert limit in knots too'

/** Opens the interactive rebase editor for feature/offline-cache, from where it left main. */
async function openRebase(p, from) {
  await rowMenu(p, from ?? (await rowOf(p, REBASE_FROM)), 'Interactive rebase')
  await p.waitForSelector(byText('Rewrite as', 'button'))
  await sleep(500)
}

scenes.rebase = (page) =>
  stills(page, 'rebase-editor', async (p) => {
    await reset(p, ['tidewater'], { clean: true, branch: 'feature/offline-cache' })
    await openRebase(p)
  })

/** Sets what happens to the commit with this subject in the rebase editor, by its label in
 * the menu: Keep, Reword, Squash, Fixup or Drop. */
async function action(p, subject, label) {
  await click(p, `button[aria-label^="What to do with ${subject}:"]`, { pause: 400 })
  await click(p, `::-p-xpath(//button[@role='option'][starts-with(normalize-space(.), ${JSON.stringify(label)})])`, { pause: 500 })
}

let rebaseFrom = null

scenes.rebaseAnim = (page) =>
  animation(
    page,
    'rebase',
    // The commit is found before the recording starts, so the search isn't part of it.
    async (p) => {
      await reset(p, ['tidewater'], { clean: true, branch: 'feature/offline-cache' })
      rebaseFrom = await rowOf(p, REBASE_FROM)
    },
    async (p) => {
      await openRebase(p, rebaseFrom)
      await action(p, 'debugging', 'Drop')
      await click(p, byText('Fold it in for me', 'button'), { pause: 600 })
      await action(p, 'wip', 'Squash')
      await sleep(600)
      await click(p, byText('Rewrite as', 'button'), { pause: 300 })
      await untilSettled(p, () => !document.querySelector('ol.plan') && document.querySelector('.row.ref.head')?.innerText.includes('offline-cache'))
      await glide(p, 700, 400, 400)
      await p.mouse.wheel({ deltaY: -3000 })
      await sleep(1500)
    },
  )

/** The button that runs a merge or rebase from its preview. */
const PREVIEW_GO = '[role=dialog] button[type=submit]'

/** Merges feature/<branch> into main, which stops on conflicts: feature/metric-units in
 * src/feed.js, and feature/reading-times in config.yaml and src/feed.js. */
async function merge(p, branch = 'metric-units') {
  await click(p, sidebarRef(branch), { button: 'right', pause: 500 })
  await click(p, byText(`Merge feature/${branch} into main`), { pause: 300 })
  // The preview names the conflict; its button goes ahead.
  await p.waitForSelector(`${PREVIEW_GO}:not([disabled])`)
  await click(p, PREVIEW_GO, { pause: 300 })
  // The merge stops on the conflict: wait for its banner, and put away git's own message.
  await p.waitForSelector('.op')
  await sleep(1000)
  if (await p.$(byText('Dismiss', 'button'))) await click(p, byText('Dismiss', 'button'), { pause: 600 })
}

scenes.conflict = (page) =>
  stills(page, 'conflict-tool', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await merge(p)
    await click(p, 'button.wip', { pause: 800 })
    await click(p, '[title="Open the conflict tool"]', { pause: 1500 })
  })

/** The conflict tool on config.yaml: one place it combined, and one where both sides changed
 * the same value. */
scenes.conflictSuggestion = (page) =>
  stills(page, 'conflict-suggestion', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await merge(p, 'reading-times')
    await click(p, 'button.wip', { pause: 800 })
    await click(p, `::-p-xpath(//button[@title='Open the conflict tool'][contains(normalize-space(.), 'config.yaml')])`, { pause: 2500 })
    await park(p)
  })

scenes.conflictAnim = (page) =>
  animation(
    page,
    'conflict',
    (p) => reset(p, ['tidewater'], { clean: true }),
    async (p) => {
      await merge(p)
      await sleep(800)
      await click(p, 'button.wip', { pause: 900 })
      await click(p, '[title="Open the conflict tool"]', { pause: 1600 })
      await click(p, byText('Take theirs', 'button'), { pause: 300 })
      await untilGit(() => !execFileSync('git', ['-C', REPO, 'diff', '--name-only', '--diff-filter=U'], { encoding: 'utf8' }).trim())
      await sleep(1500)
      await click(p, byText('Commit the merge', 'button'), { pause: 300 })
      await untilGit(() => !operationRunning())
      await untilSettled(p, () => /clean/i.test(document.querySelector('button.wip')?.innerText ?? ''))
    },
  )

scenes.commitAnim = (page) =>
  animation(
    page,
    'stage-and-commit',
    (p) => reset(p),
    async (p) => {
      await click(p, file('src/alerts.js'), { pause: 1200 })
      await click(p, byText('Stage hunk', 'button'), { pause: 300 })
      // Esc while it's still staging shows an error (#391).
      await untilGit(() => execFileSync('git', ['-C', REPO, 'diff', '--cached', '--name-only'], { encoding: 'utf8' }).includes('src/alerts.js'))
      await untilSettled(p)
      await keys(p, 'Esc', { hold: 700 })
      await click(p, 'textarea[aria-label="Commit summary"], input[aria-label="Commit summary"]', { pause: 300 })
      await type(p, 'Soften the wind alert and add a knots helper')
      await sleep(500)
      await keys(p, 'Ctrl+Enter', { hold: 800 })
      await untilSettled(p, () => document.querySelector('[aria-label="Commit summary"]')?.value === '')
      // Long enough to see the new commit arrive at the top of the graph.
      await sleep(2500)
    },
  )

scenes.undoAnim = (page) =>
  animation(
    page,
    'undo',
    (p) => reset(p, ['tidewater'], { clean: true }),
    async (p) => {
      const before = headOf()
      await click(p, sidebarRef('offline-cache'), { button: 'right', pause: 500 })
      await click(p, byText('Merge feature/offline-cache into main'), { pause: 300 })
      await p.waitForSelector(`${PREVIEW_GO}:not([disabled])`)
      await click(p, PREVIEW_GO, { pause: 300 })
      await untilGit(() => headOf() !== before)
      await untilSettled(p, () => document.querySelector('button[aria-label="Undo"]')?.disabled === false)
      const merged = headOf()
      await keys(p, 'Ctrl+Z', { hold: 1000 })
      await untilGit(() => headOf() !== merged)
      await untilSettled(p, () => ![...document.querySelectorAll('.row.ref')].some((r) => r.innerText.includes('main') && r.innerText.includes('↑')))
    },
  )

scenes.paletteAnim = (page) =>
  animation(
    page,
    'palette',
    (p) => reset(p, ['tidewater'], { clean: true }),
    async (p) => {
      await keys(p, 'Ctrl+K', { hold: 500 })
      await type(p, 'pull reb', 90)
      await sleep(900)
      await keys(p, 'Esc', { hold: 400 })
      await keys(p, 'Ctrl+K', { hold: 400 })
      await type(p, 'fetch', 90)
      await sleep(500)
      await keys(p, 'Enter', { hold: 800 })
      await untilSettled(p)
    },
  )

scenes.searchAnim = (page) =>
  animation(
    page,
    'search',
    (p) => reset(p, ['tidewater'], { clean: true }),
    async (p) => {
      await keys(p, 'Ctrl+F', { hold: 400 })
      await type(p, 'Closes: #14', 80)
      await sleep(400)
      await keys(p, 'Enter', { hold: 1500 })
      await keys(p, 'Ctrl+F', { hold: 300 })
      await p.keyboard.down('Control')
      await p.keyboard.press('a')
      await p.keyboard.up('Control')
      await type(p, 'Sarah', 80)
      await keys(p, 'Enter', { hold: 900 })
      await keys(p, 'Enter', { hold: 900 })
      await keys(p, 'Enter', { hold: 1200 })
    },
  )

// ── The sidebar and what's new around it ──────────────────────────────────────────────

/** The sidebar alone: the rail and its panel. */
const SIDEBAR = { x: 0, y: 40, width: 280, height: 520 }
const rail = (name) => `nav.rail button[aria-label^="${name}"]`
const FILTER = 'input[aria-label="Filter everything in the sidebar"]'

scenes.sidebarBranches = (page) =>
  stills(page, 'sidebar-branches', (p) => reset(p, ['tidewater'], { clean: true }), SIDEBAR)

scenes.sidebarCare = (page) =>
  stills(
    page,
    'sidebar-needs-care',
    async (p) => {
      await reset(p, ['tidewater'], { clean: true })
      await click(p, byText('Needs care', 'button'), { pause: 500 })
    },
    SIDEBAR,
  )

scenes.sidebarFilter = (page) =>
  stills(
    page,
    'sidebar-filter',
    async (p) => {
      await reset(p, ['tidewater'], { clean: true })
      await click(p, FILTER)
      await p.keyboard.type('v0')
      await sleep(600)
    },
    SIDEBAR,
  )

scenes.sidebarRepository = (page) =>
  stills(
    page,
    'sidebar-repository',
    async (p) => {
      await reset(p, ['tidewater'], { clean: true })
      await click(p, rail('Repository'), { pause: 300 })
      await p.waitForSelector('.repo-panel h3 .count', { timeout: 30000 })
      await sleep(500)
    },
    SIDEBAR,
  )

scenes.sidebarAnim = (page) =>
  animation(
    page,
    'sidebar-panels',
    (p) => reset(p, ['tidewater'], { clean: true }),
    async (p) => {
      for (const name of ['Remotes', 'Tags', 'Stashes', 'Repository']) await click(p, rail(name), { pause: 1000 })
      await click(p, rail('Branches'), { pause: 900 })
      await click(p, FILTER, { pause: 300 })
      await type(p, 'v0', 140)
      await sleep(1200)
      await click(p, rail('Tags'), { pause: 1200 })
      await click(p, rail('Branches'), { pause: 900 })
      await click(p, 'button[aria-label="Clear the filter"]', { pause: 700 })
      await click(p, byText('Needs care', 'button'), { pause: 1400 })
    },
  )

/** A commit's menu, with the submenu of one of the branches on it open. It's opened from the
 * keyboard, since parking the pointer for the still would close a hovered submenu. */
scenes.commitMenu = (page) =>
  stills(page, 'commit-menu', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    const r = await rowOf(p, 'Document the units')
    await clickAt(p, r.x, r.y, { button: 'right', pause: 500 })
    await p.keyboard.press('End')
    await p.keyboard.press('ArrowUp')
    await p.keyboard.press('ArrowRight')
    await sleep(500)
  })

scenes.upstream = (page) =>
  stills(page, 'set-upstream', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await click(p, sidebarRef('metric-units'), { button: 'right', pause: 500 })
    await click(p, byText('Set upstream of feature/metric-units'), { pause: 700 })
  })

/** Drags from one point to another, slowly enough to see the drop marker. */
async function drag(p, from, to) {
  await glide(p, from.x, from.y, 500)
  await sleep(300)
  await p.mouse.down()
  await glide(p, to.x, to.y, 900)
  await sleep(350)
  await p.mouse.up()
  await sleep(1000)
}

const middle = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
const card = (name) => `::-p-xpath(//*[@data-card][.//h3[normalize-space(.)="${name}"]])`

scenes.reorderAnim = (page) =>
  animation(
    page,
    'reorder',
    async (p) => {
      await reset(p, [])
      await p.evaluate(async (demo) => {
        const A = window.go.app.App
        await A.GroupAction('create', ['Field notes'])
        await A.GroupAction('add', ['Field notes', `${demo}tide-tables`])
      }, DEMO)
      await p.reload({ waitUntil: 'networkidle0' })
      await overlay(p)
      await sleep(800)
    },
    async (p) => {
      // A repository within its group: the first, down past the last.
      const harbour = await p.waitForSelector(card('Harbour team'))
      const repos = await harbour.$$('[data-repo]')
      await repos[0].hover()
      await sleep(250)
      const grip = await (await repos[0].$('.repo-grip')).boundingBox()
      const last = await repos.at(-1).boundingBox()
      mouse = middle(await repos[0].boundingBox())
      await drag(p, middle(grip), { x: middle(grip).x, y: last.y + last.height - 2 })
      // Then the whole group, past the other one.
      await harbour.hover()
      await sleep(250)
      const cardGrip = await (await harbour.$('.card-grip')).boundingBox()
      const other = await (await p.waitForSelector(card('Field notes'))).boundingBox()
      await drag(p, middle(cardGrip), { x: other.x + other.width - 4, y: other.y + 10 })
      await p.waitForFunction(() => document.querySelector('[data-card]')?.innerText.includes('Field notes'), { timeout: 30000 })
      await sleep(800)
    },
  )

// ── The Git Config tab ────────────────────────────────────────────────────────────────

/** Opens the Git Config tab on tidewater's config (or global, with global set) in one view,
 * after a reset. It refuses to run unless the app's global config is the demo's made-up one,
 * so nobody's own config can end up in a screenshot. */
async function gitConfigTab(p, view, { global = false } = {}) {
  await reset(p, ['tidewater'], { clean: true })
  const demo = path.win32.join(DEMO, 'gitconfig').toLowerCase()
  const actual = await p.evaluate(() => window.go.app.App.GitConfigScopes('').then((s) => s.global))
  if (path.win32.resolve(actual).toLowerCase() !== demo) {
    throw new Error(`the app reads global config from ${actual}; start the app with GIT_CONFIG_GLOBAL=${demo}`)
  }
  // A tab left from an earlier scene holds that scene's edits: close it without saving.
  await p.evaluate(async () => {
    const close = document.querySelector('[aria-label="Close Git Config"]')
    if (!close) return
    close.click()
    await new Promise((r) => setTimeout(r, 300))
    ;[...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.includes('Discard'))?.click()
  })
  await sleep(400)
  await click(p, byText('tidewater', 'button'), { button: 'right', pause: 400 })
  await click(p, byText('Edit git config…'), { pause: 900 })
  if (global) await click(p, `::-p-xpath(//nav[contains(@class,"rail")]//button[contains(., "Global")])`, { pause: 700 })
  await click(p, `::-p-xpath(//nav[contains(@class,"rail")]//button[normalize-space(text())="${view}"])`, { pause: 900 })
  // Park the pointer in one jump: a glide would cross rows and leave one mid-fade from its
  // hover in the still.
  await p.mouse.move(WIDTH - 2, HEIGHT - 2)
  mouse = { x: WIDTH - 2, y: HEIGHT - 2 }
  await sleep(400)
}

scenes.gitconfig = (page) =>
  stills(page, 'gitconfig-settings', async (p) => {
    await gitConfigTab(p, 'Settings')
    // Two edits, so changed rows show their marks.
    await click(p, `::-p-xpath(//div[@data-key="core.autocrlf"]//button[normalize-space()="true"])`)
    await click(p, `::-p-xpath(//div[@data-key="core.filemode"]//input)`)
    await sleep(600)
  })

scenes.gitconfigAliases = (page) =>
  stills(page, 'gitconfig-aliases', async (p) => {
    await gitConfigTab(p, 'Aliases', { global: true })
  })

scenes.gitconfigRaw = (page) =>
  stills(page, 'gitconfig-raw', async (p) => {
    await gitConfigTab(p, 'Raw text')
    // Break the first header, so the error shows on its line.
    const line = await p.waitForSelector(`::-p-xpath(//div[contains(@class,"cm-line")][starts-with(normalize-space(),"[core")])`)
    await line.click()
    await p.keyboard.press('End')
    if ((await line.evaluate((el) => el.textContent.trim())) === '[core]') await p.keyboard.press('Backspace')
    await sleep(1200)
  })

scenes.gitconfigHistory = (page) =>
  stills(page, 'gitconfig-history', async (p) => {
    await gitConfigTab(p, 'Settings')
    // Two saves, so there are backups to compare. The file is named as the app knows it,
    // which may differ from T:\ (git resolves a mapped drive), since backups go by path.
    await p.evaluate(async (repo) => {
      const A = window.go.app.App
      const file = (await A.GitConfigScopes(repo)).local
      await A.OpenGitConfig(file)
      await A.SetGitConfig(file, 'fetch.prune', 'true')
      await A.SaveGitConfig(file, true)
      await A.SetGitConfig(file, 'pull.rebase', 'merges')
      await A.SaveGitConfig(file, true)
    }, REPO)
    await click(p, `::-p-xpath(//nav[contains(@class,"rail")]//button[normalize-space(text())="History"])`, { pause: 1200 })
  })

// ── The Insights tab ──────────────────────────────────────────────────────────────────

/** Opens Insights on tidewater, or on the "Harbour team" group of all three demo
 * repositories, in one view. Results come from the demo's fixed history, measured from its
 * own branch tip, so the shots come out the same every run. */
async function insightsTab(p, view, { group = false } = {}) {
  await reset(p, ['tidewater'], { clean: true })
  await p.evaluate(async (demo) => {
    const A = window.go.app.App
    await A.GroupAction('create', ['Harbour team']).catch(() => {})
    for (const name of ['tidewater', 'harbour-api', 'tide-tables']) await A.GroupAction('add', ['Harbour team', `${demo}${name}`]).catch(() => {})
    // Default thresholds, whatever an earlier run left saved. Scopes go by the path the app
    // knows the repository by, which may not be T:\ (git resolves a mapped drive).
    const defaults = { stale: 7, longLived: 14, behind: 50, size: 500 }
    const tidewater = (await A.OpenRepo(`${demo}tidewater`))?.path
    if (tidewater) await A.SetInsightsThresholds(`repo:${tidewater}`, defaults)
    await A.SetInsightsThresholds('group:Harbour team', defaults)
  }, DEMO)
  // Only tidewater's tabs belong in these shots: close Insights and Git Config from earlier
  // scenes, discarding any config edits.
  await p.evaluate(async () => {
    document.querySelector('[aria-label="Close Insights"]')?.click()
    const config = document.querySelector('[aria-label="Close Git Config"]')
    if (!config) return
    config.click()
    await new Promise((r) => setTimeout(r, 300))
    ;[...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.includes('Discard'))?.click()
  })
  await sleep(400)
  await click(p, byText('tidewater', 'button'), { button: 'right', pause: 400 })
  await click(p, `::-p-xpath(//*[@role="menuitem" and contains(., "Insights")])`, { pause: 2500 })
  // A tab that came back with the session can be open without being the one in front.
  if (!(await p.$('.insights'))) {
    await p.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.innerText.includes('Insights'))?.click())
    await p.waitForSelector('.insights .rail select', { timeout: 30000 })
    await sleep(2000)
  }
  if (group) {
    await p.evaluate(() => {
      const sel = document.querySelector('.insights .rail select')
      sel.value = 'group:Harbour team'
      sel.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await sleep(4000)
  }
  if (view !== 'Overview') await click(p, `::-p-xpath(//nav[contains(@class,"rail")]//button[starts-with(normalize-space(.), "${view}")])`, { pause: 1500 })
  // Results, then the conflict checks, which run in the background. A shot taken before they
  // land says "Computing…", and the next scene's rebuild of the demo races the trial merges.
  await waiting(() =>
    p.waitForFunction(
      // Copy summary is offered once there are results, in every view.
      () =>
        [...document.querySelectorAll('.insights .exports button')].some((b) => b.textContent.includes('Copy summary')) &&
        !document.querySelector('.insights .busy') &&
        !/checking/.test(document.querySelector('.insights .main')?.innerText ?? ''),
      { timeout: 120000, polling: 250 },
    ),
  )
  await sleep(800)
  await p.mouse.move(WIDTH - 2, HEIGHT - 2)
  mouse = { x: WIDTH - 2, y: HEIGHT - 2 }
  await sleep(400)
}

scenes.insights = (page) => stills(page, 'insights-overview', (p) => insightsTab(p, 'Overview', { group: true }))

scenes.insightsShipped = (page) => stills(page, 'insights-shipped', (p) => insightsTab(p, 'Shipped'))

scenes.insightsAttention = (page) => stills(page, 'insights-attention', (p) => insightsTab(p, 'Needs attention'))

scenes.insightsSummary = (page) =>
  stills(page, 'insights-summary', async (p) => {
    await insightsTab(p, 'Overview', { group: true })
    await click(p, byText('Copy summary', 'button'), { pause: 1200 })
    await p.mouse.move(WIDTH - 2, HEIGHT - 2)
    mouse = { x: WIDTH - 2, y: HEIGHT - 2 }
    await sleep(400)
  })

// ── Git tools: previews, bisect, ignoring and links ───────────────────────────────────

/** Opens the command palette and runs the command its text finds. */
async function palette(p, text, { show = false } = {}) {
  if (show) await keys(p, 'Ctrl+K', { hold: 400 })
  else {
    await p.keyboard.down('Control')
    await p.keyboard.press('k')
    await p.keyboard.up('Control')
    await sleep(300)
  }
  await type(p, text, show ? 80 : 0)
  await sleep(show ? 600 : 300)
  await p.keyboard.press('Enter')
  await sleep(800)
}

/** Parks the pointer in one jump, so no row is left mid-fade from its hover. */
async function park(p) {
  await p.mouse.move(WIDTH - 2, HEIGHT - 2)
  mouse = { x: WIDTH - 2, y: HEIGHT - 2 }
  await sleep(400)
}

scenes.mergePreview = (page) =>
  stills(page, 'merge-preview', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await click(p, sidebarRef('metric-units'), { button: 'right', pause: 500 })
    await click(p, byText('Merge feature/metric-units into main'), { pause: 300 })
    await p.waitForSelector(`${PREVIEW_GO}:not([disabled])`)
    await park(p)
  })

scenes.operationStrip = (page) =>
  stills(page, 'operation-strip', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await merge(p)
    await click(p, 'button.wip', { pause: 800 })
    await park(p)
  })

// The bug the bisect looks for: the map still says "km/h" after this commit made it knots.
const BROKE_IT = 'Show wind in knots'
const git = (...args) => execFileSync('git', ['-C', REPO, ...args], { encoding: 'utf8' }).trim()

/** Starts a bisect from the command palette: HEAD is bad, and the last tag is suggested as good. */
async function startBisect(p, show = false) {
  await palette(p, 'broke it', { show })
  await p.waitForSelector('[role=dialog] button[type=submit]:not([disabled])')
  await sleep(show ? 1500 : 300)
  await click(p, '[role=dialog] button[type=submit]', { pause: 300 })
  await p.waitForSelector('.op.bisect')
  await sleep(1500)
}

/** Answers the bisect's question about the commit it checked out, as someone testing it would. */
async function answerBisect(p) {
  const culprit = git('log', '--all', '--format=%H', `--grep=^${BROKE_IT}$`).split('\n')[0]
  let broken = true
  try {
    git('merge-base', '--is-ancestor', culprit, headOf())
  } catch {
    broken = false
  }
  const ask = () => p.evaluate(() => document.querySelector('.op.bisect .ask')?.innerText ?? '')
  const asked = await ask()
  await click(p, broken ? '.op.bisect .actions button.btn.danger:not(.sm)' : '.op.bisect .actions button.btn.success', { pause: 300 })
  // The strip stays up for the whole bisect, so there's no quiet page to wait for: it moves
  // on when it asks about another commit, or says the commit is found.
  await waiting(async () => {
    for (const start = Date.now(); !(await p.$('.op.bisect.found')) && (await ask()) === asked; await sleep(100)) {
      if (Date.now() - start > 90000) throw new Error('the bisect never moved on')
    }
  })
  await sleep(1500)
}

scenes.bisect = (page) =>
  stills(page, 'bisect-step', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await startBisect(p)
    await answerBisect(p)
    await park(p)
  })

scenes.bisectAnim = (page) =>
  animation(
    page,
    'bisect',
    (p) => reset(p, ['tidewater'], { clean: true }),
    async (p) => {
      await startBisect(p, true)
      await sleep(1200)
      for (let step = 0; step < 6 && !(await p.$('.op.bisect.found')); step++) {
        await answerBisect(p)
        await sleep(1400)
      }
      await sleep(1500)
    },
  )

/** Untracked files worth ignoring: two logs and a private settings file. */
async function clutter(p) {
  mkdirSync(path.join(REPO, 'logs'), { recursive: true })
  writeFileSync(path.join(REPO, 'logs', 'server.log'), 'listening on 8080\n')
  writeFileSync(path.join(REPO, 'logs', 'feed.log'), 'HBR ok\n')
  writeFileSync(path.join(REPO, '.env.local'), 'FEED_URL=http://localhost:9000\n')
  await p.waitForSelector(file('server.log'), { timeout: 30000 })
  await untilSettled(p)
}

scenes.ignoreDialog = (page) =>
  stills(page, 'ignore-dialog', async (p) => {
    await reset(p)
    await clutter(p)
    await click(p, file('server.log'), { button: 'right', pause: 500 })
    // The submenu opens on hover, and closes if the pointer wanders on its way to an item.
    const parent = await centre(p, `::-p-xpath(//*[@role='menuitem'][@aria-haspopup='menu'][starts-with(normalize-space(.), 'Ignore')])`)
    await glide(p, parent.x, parent.y)
    await sleep(600)
    await (await p.waitForSelector(byText('Ignore…'), { visible: true })).click()
    await sleep(800)
    await click(p, `::-p-xpath(//label[contains(., 'Every .log file')])`, { pause: 900 })
    await park(p)
  })

scenes.ignoreRules = (page) =>
  stills(page, 'ignore-rules', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    // Something for each rule to be ignoring, so the counts aren't all zero.
    mkdirSync(path.join(REPO, 'node_modules', 'vite'), { recursive: true })
    writeFileSync(path.join(REPO, 'node_modules', 'vite', 'package.json'), '{}\n')
    writeFileSync(path.join(REPO, '.env'), 'FEED_URL=http://localhost:9000\n')
    writeFileSync(path.join(REPO, '.gitignore'), 'node_modules/\n.env\n*.log\n!keep.log\n/build/\n')
    git('add', '.gitignore')
    await sleep(1500)
    // The global excludes file in the shot has to be the demo's, never the one of whoever runs this.
    const excludes = await p.evaluate(() => window.go.app.App.RestoreSession().then((s) => window.go.app.App.IgnoreFileNames(s.tabs[0].path)).then((n) => n.global))
    if (path.win32.resolve(excludes).toLowerCase() !== path.win32.join(DEMO, 'gitignore').toLowerCase()) {
      throw new Error(`the app reads global excludes from ${excludes}, not the demo's`)
    }
    await palette(p, 'Edit ignore rules')
    await p.waitForSelector('aside.check input')
    await click(p, 'aside.check input', { pause: 200 })
    await p.keyboard.type('logs/keep.log')
    await sleep(1200)
    await park(p)
  })

// ── People and the mailmap ────────────────────────────────────────────────────────────
// Tidewater has one person under two addresses, Jessica Nguyen, and no .mailmap.

/** The line that joins Jessica's two addresses, as the Same person dialog writes it. */
const JESSICA = 'Jessica Nguyen <jessica@tidewater.example> <jessica.nguyen@harbourmail.example>'

/** Opens the People tab and waits for everyone the history names. */
async function people(p, { show = false } = {}) {
  // A file a scene has just written has the app reading the repository again, and a palette
  // opened in the middle of that can miss the first letters typed into it.
  await untilSettled(p)
  await palette(p, 'See people', { show })
  await waiting(() => p.waitForSelector('ul[aria-label="People"] li', { timeout: 90000 }))
  await sleep(700)
}

scenes.people = (page) =>
  stills(page, 'people', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await people(p)
    await p.waitForSelector(byText('Same person…'))
    await park(p)
  })

scenes.peopleSamePerson = (page) =>
  stills(page, 'people-same-person', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await people(p)
    await click(p, byText('Same person…'), { pause: 600 })
    // The line is worked out by the backend, a moment after the dialog opens.
    await p.waitForSelector('[role=dialog] pre.lines')
    await sleep(500)
    await park(p)
  })

scenes.peopleText = (page) =>
  stills(page, 'people-text', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    // A mailmap with a line of each kind the notes tell apart: one a later line replaces, one
    // that joins, one about someone who isn't in the history, and one git can't read.
    writeFileSync(
      path.join(REPO, '.mailmap'),
      [
        '# One line for each address someone has used.',
        JESSICA.replace('Jessica', 'Jess'),
        JESSICA,
        'Kevin Walsh <kevin@contractors.example> <kev@oldmill.example>',
        'Marcus Johnson',
        '',
      ].join('\n'),
    )
    await sleep(1500)
    await people(p)
    await click(p, `::-p-xpath(//div[@role='group'][@aria-label='Show']/button[normalize-space(.)='Text'])`, { pause: 600 })
    await p.waitForSelector('.rules .rule .what')
    await click(p, 'aside.check input', { pause: 200 })
    await p.keyboard.type('jessica.nguyen@harbourmail.example')
    await p.waitForSelector('aside.check .answer strong')
    await sleep(600)
    await park(p)
  })

// ── Help marks (#1364) ────────────────────────────────────────────────────────────────

/** The demo says no tool helped write it, so the help scenes add a day of commits that do, on
 * top of main: one with Claude as co-author, one an agent made, one with Assisted-by, and one
 * that says nothing, as most don't. */
function helpCommits() {
  const commit = (who, email, when, file, line, message) => {
    const target = path.join(REPO, file)
    writeFileSync(target, readFileSync(target, 'utf8') + line + '\n')
    run('git', ['-C', REPO, 'add', file])
    const env = { ...process.env, GIT_AUTHOR_NAME: who, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: who, GIT_COMMITTER_EMAIL: email, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when }
    execFileSync('git', ['-C', REPO, 'commit', '-q', '--no-verify', '-F', '-'], { input: message, env, stdio: ['pipe', 'pipe', 'pipe'] })
  }
  commit('Tyler Brooks', 'tyler@tidewater.example', '2026-10-22T09:10:00Z', 'src/feed.js', '// Stations are read side by side.', 'Read the stations side by side\n\nEach station has its own time limit, so a slow one no longer holds up the rest.\n\nCo-authored-by: Claude Opus 5.5 <noreply@anthropic.com>\n')
  commit('Copilot', '198982749+Copilot@users.noreply.github.com', '2026-10-22T10:40:00Z', 'src/alerts.js', '// Knots round to one place.', 'Round knots to one place\n\nCo-authored-by: Emily Carter <emily@tidewater.example>\n')
  commit('Marcus Johnson', 'marcus@tidewater.example', '2026-10-22T13:05:00Z', 'src/alerts.js', '// Quiet hours end at six.', 'End quiet hours at six\n')
  commit('Sarah Mitchell', 'sarah@tidewater.example', '2026-10-22T15:30:00Z', 'src/feed.js', '// Breakwater reports in metres.', 'Read the Breakwater gauge in metres\n\nAssisted-by: Codex\n')
}

/** The day's commits with their marks, close up. */
scenes.helpMarks = (page) =>
  stills(
    page,
    'help-marks',
    async (p) => {
      await reset(p, ['tidewater'], { clean: true, then: helpCommits })
      // The note has a picture of its own.
      await click(p, byText('Got it', 'button'))
      await selectCommit(p, 'Read the stations side by side')
      await park(p)
    },
    async (p) => {
      // From the day's line down to the selected commit, the oldest of the four.
      const card = await (await p.waitForSelector('.row-actions', { visible: true })).boundingBox()
      const s = await (await p.$('.scroller')).boundingBox()
      const top = Math.max(s.y, card.y - 380)
      return { x: s.x, y: top, width: s.width, height: card.y + 60 - top }
    },
  )

/** The commit panel's Help row (#1367), in Details, with the trailer it was read from. */
scenes.helpPanel = (page) =>
  stills(
    page,
    'help-panel',
    async (p) => {
      await reset(p, ['tidewater'], { clean: true, then: helpCommits })
      await click(p, byText('Got it', 'button'))
      await selectCommit(p, 'Read the stations side by side')
      await click(p, "::-p-xpath(//aside[@aria-label='Commit details']//*[@role='tab'][normalize-space(.)='Details'])", { pause: 600 })
      await park(p)
    },
    async (p) => {
      // Down to the commit's parent, the last line of Details.
      const a = await (await p.$('aside[aria-label="Commit details"]')).boundingBox()
      return { ...a, height: Math.min(a.height, 520) }
    },
  )

/** The note the first mark a repository shows comes with (#1370). */
scenes.helpNote = (page) =>
  stills(
    page,
    'help-note',
    async (p) => {
      await reset(p, ['tidewater'], { clean: true, then: helpCommits })
      await p.waitForSelector('::-p-aria(What the help mark means)')
      await park(p)
    },
    async (p) => {
      const n = await (await p.$('.help-note')).boundingBox()
      return { x: n.x, y: n.y, width: n.width, height: n.height + 200 }
    },
  )

/** Settings › This repository › AI tools (#1370): the rules the mark reads commits by. */
scenes.helpSettings = (page) =>
  stills(page, 'help-settings', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await p.keyboard.down('Control')
    await p.keyboard.press(',')
    await p.keyboard.up('Control')
    await p.waitForSelector('nav[aria-label="Settings sections"]', { timeout: 30000 })
    await toSection(p, 'This repository')
    await click(p, '#help-rules-toggle', { pause: 800 })
    await p.evaluate(() => document.querySelector('#help-rules-toggle')?.closest('.setting')?.scrollIntoView({ block: 'start' }))
    await p.evaluate(() => document.activeElement?.blur())
    await sleep(500)
  })

scenes.authorCard = (page) =>
  stills(page, 'author-card', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    writeFileSync(path.join(REPO, '.mailmap'), `${JESSICA}\n`)
    await sleep(1500)
    // One of the two commits she made under the other address.
    await selectCommit(p, 'Correct the drifting gauge at Gull Point')
    await click(p, 'aside[aria-label="Commit details"] button.author', { pause: 500 })
    // The count reads the whole history the first time.
    await waiting(() => p.waitForFunction(() => /commits?/.test(document.querySelector('[role=dialog][aria-label^="About"] [role=status]')?.textContent ?? '') && !document.body.innerText.includes('Counting'), { timeout: 90000 }))
    await sleep(400)
    await park(p)
  })

scenes.mailmapAnim = (page) =>
  animation(
    page,
    'mailmap',
    (p) => reset(p, ['tidewater'], { clean: true }),
    async (p) => {
      await people(p, { show: true })
      await sleep(900)
      await click(p, byText('Same person…'), { pause: 500 })
      await waiting(() => p.waitForSelector('[role=dialog] pre.lines'))
      await sleep(1600)
      await click(p, byText('Add the line'), { pause: 1500 })
      await click(p, byText('Create .mailmap…'), { pause: 1600 })
      await click(p, `::-p-xpath(//*[@role='dialog']//button[normalize-space(.)='Create .mailmap'])`, { pause: 600 })
      await untilGit(() => existsSync(path.join(REPO, '.mailmap')))
      await sleep(1800)
    },
  )

scenes.links = (page) =>
  stills(page, 'links', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await p.evaluate(async () => {
      const A = window.go.app.App
      const repo = (await A.RestoreSession()).tabs[0].path
      const rule = (name, pattern, url) => ({ name, pattern, url, in: ['message', 'trailers', 'branches'], shipped: true, enabled: true, scope: 'local' })
      await A.SaveLinkRule(repo, rule('Tidewater issues', '#(\\d+)', 'https://tracker.tidewater.example/issues/{1}'), '')
      await A.SaveLinkRule(repo, rule('Harbour Jira', '\\b(HBR|TIDE)-\\d+\\b', 'https://harbour.atlassian.net/browse/{0}'), '')
    })
    await p.keyboard.down('Control')
    await p.keyboard.press(',')
    await p.keyboard.up('Control')
    // Settings opens at a section of its own; the links are read once Links shows.
    await p.waitForSelector('nav[aria-label="Settings sections"]', { timeout: 30000 })
    await toSection(p, 'Links')
    await p.waitForSelector('input[aria-label="Tidewater issues on"]', { timeout: 30000 })
    await sleep(500)
    await park(p)
  })

/** Shows a section of the Settings panel, by its name in the list down the left. */
async function toSection(p, name) {
  await p.evaluate((name) => {
    const nav = document.querySelector('nav[aria-label="Settings sections"]')
    ;[...(nav?.querySelectorAll('button') ?? [])].find((b) => b.textContent.trim() === name)?.click()
    // The search box has the focus when Settings opens: its ring doesn't belong in the picture.
    document.activeElement?.blur()
  }, name)
  await sleep(300)
}

/** Scrolls a dialog's fieldset to the top, with a little air above its legend. */
async function toLegend(p, name) {
  await p.evaluate((name) => {
    const legend = [...document.querySelectorAll('legend')].find((l) => l.textContent.trim() === name)
    let box = legend?.parentElement
    while (box && !(box.scrollHeight > box.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
    if (box) box.scrollTop += legend.getBoundingClientRect().top - box.getBoundingClientRect().top - 24
  }, name)
  await sleep(300)
}

/** Types into the search above the Settings sections. */
async function searchSettings(p, text) {
  await p.waitForSelector('input[aria-label="Search settings"]', { timeout: 30000 })
  await p.click('input[aria-label="Search settings"]')
  await p.keyboard.type(text, { delay: 40 })
  await sleep(500)
}

// ── Remotes ───────────────────────────────────────────────────────────────────────────
// The demo's one remote, origin, is a folder. These scenes give tidewater the remotes a project
// on a forge has: its repository and a teammate's fork on GitHub, a mirror on GitLab.com, and a
// backup reached only over SSH. Those addresses are made up and can't be fetched (an insteadOf
// rewrite wouldn't do: the app shows the address git really uses), so their branches are
// written straight into refs/remotes, and FETCH_HEAD is written to say what each sent last.
// The practice repository readers build keeps its one remote, so Fetch still works for them.
//
// The app keeps its own fetch times in the cache folder, %LOCALAPPDATA%\GitRevenge\fetched.
// Start the app and this script with the same LOCALAPPDATA, since fetchTimes edits the file
// there. A scratch folder keeps them out of your own; then set GOCACHE to your usual one
// (`go env GOCACHE`), or scripts/dev.mjs builds everything afresh.
const MADE_UP = {
  upstream: { url: 'https://github.com/tidewater-weather/tidewater.git', ago: 2 * 3600, branches: { main: 'origin/main~3', 'release/v1.9': 'origin/release/v1.9' } },
  sarah: { url: 'https://github.com/sarah-mitchell/tidewater.git', ago: 5 * 86400, branches: { main: 'origin/main~3', 'feature/offline-cache': 'origin/feature/offline-cache~1' } },
  gitlab: { url: 'https://gitlab.com/tidewater-weather/tidewater.git', ago: 3 * 86400, branches: { main: 'origin/main~3', 'release/v1.9': 'origin/release/v1.9' } },
  // Its time comes from FETCH_HEAD alone: over a week ago, so its age is in ochre.
  backup: { url: 'git@backup.tidewater.example:tidewater.git', branches: { main: 'origin/main~12', 'release/v1.9': 'origin/release/v1.9' } },
}
const FETCH_HEAD_AGO = 9 * 86400
// A branch the demo merged and deleted, still here as origin's: Tidy calls it gone.
const LEFTOVER = { 'origin/feature/station-map': 'origin/main~60' }

/** Adds the made-up remotes and their branches, and has origin push to the mirror and the
 * backup too. Runs before the repository opens. */
function addRemotes() {
  for (const [name, r] of Object.entries(MADE_UP)) {
    git('remote', 'add', name, r.url)
    for (const [b, rev] of Object.entries(r.branches)) git('update-ref', `refs/remotes/${name}/${b}`, git('rev-parse', rev))
  }
  git('config', '--add', 'remote.origin.pushurl', git('config', 'remote.origin.url'))
  for (const name of ['gitlab', 'backup']) git('config', '--add', 'remote.origin.pushurl', MADE_UP[name].url)
}

/** Dates each remote's last fetch, with the repository open, and opens the Remotes panel
 * grouped as given, wide enough for the hosts' names. The app writes a time down only when it
 * fetches, so origin is fetched for real, then the file it wrote is edited. */
async function fetchTimes(p, grouping = 'remote', width = 340) {
  await p.evaluate(
    async (remoteGrouping, width) => {
      const A = window.go.app.App
      const repo = (await A.RestoreSession()).tabs[0].path
      await A.Fetch(repo, 'origin')
      localStorage.setItem(`gitrevenge.sidebar:${repo}`, JSON.stringify({ panel: 'remotes', collapsed: false, width, open: {}, sort: 'name', remoteGrouping }))
    },
    grouping,
    width,
  )
  const dir = path.join(process.env.LOCALAPPDATA ?? '', 'GitRevenge', 'fetched')
  const [log] = readdirSync(dir)
    .map((f) => path.join(dir, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
  const now = Math.floor(Date.now() / 1000)
  const times = { ...JSON.parse(readFileSync(log, 'utf8')), origin: now - 4 * 60 }
  for (const [name, r] of Object.entries(MADE_UP)) if (r.ago) times[name] = now - r.ago
  writeFileSync(log, JSON.stringify(times))
  // Fetching origin pruned whatever origin doesn't have, so the leftover goes in after.
  for (const [ref, rev] of Object.entries(LEFTOVER)) git('update-ref', `refs/remotes/${ref}`, git('rev-parse', rev))
  // What each remote sent last: origin's lines as its fetch wrote them, then the others'.
  const head = path.join(REPO, '.git', 'FETCH_HEAD')
  const lines = readFileSync(head, 'utf8').trimEnd().split('\n')
  for (const r of Object.values(MADE_UP)) {
    for (const [b, rev] of Object.entries(r.branches)) lines.push(`${git('rev-parse', rev)}\tnot-for-merge\tbranch '${b}' of ${r.url.replace(/\.git$/, '')}`)
  }
  writeFileSync(head, lines.join('\n') + '\n')
  const then = new Date((now - FETCH_HEAD_AGO) * 1000)
  utimesSync(head, then, then)
  // The panel reads the remotes when the repository opens.
  await p.reload({ waitUntil: 'networkidle0' })
  await overlay(p)
  await p.waitForSelector('.row.ref')
  // Until the remotes' hosts are read, Host groups by remote and the rows have no chips. The
  // backup's age, the one marked stale, comes last.
  if (grouping !== 'name') await p.waitForSelector('.row.folder .meta.age.stale', { timeout: 30000 })
  await sleep(1200)
}

/** The Remotes panel with the made-up remotes, grouped as given. */
async function remotesPanel(p, grouping, width) {
  await reset(p, ['tidewater'], { clean: true, remotes: true })
  await fetchTimes(p, grouping, width)
}

/** The sidebar at the Remotes scenes' width: the rail's 44 pixels and the panel's 340. */
const REMOTES = { x: 0, y: 40, width: 384, height: 600 }

scenes.remotesByHost = (page) => stills(page, 'remotes-by-host', (p) => remotesPanel(p, 'host'), REMOTES)

// Wider, for the four chips a row shows and the count of main's five remotes.
scenes.remotesByName = (page) => stills(page, 'remotes-by-name', (p) => remotesPanel(p, 'name', 480), { ...REMOTES, width: 524 })

scenes.remoteMenu = (page) =>
  stills(page, 'remote-menu', async (p) => {
    await remotesPanel(p, 'host')
    await click(p, 'button[aria-label="More for upstream"]', { pause: 700 })
  })

scenes.tidy = (page) =>
  stills(page, 'tidy', async (p) => {
    await remotesPanel(p)
    await p.evaluate(async () => {
      const A = window.go.app.App
      await A.SetQuietDays((await A.RestoreSession()).tabs[0].path, 182)
    })
    await click(p, 'button[aria-label="More for origin"]', { pause: 500 })
    await click(p, byText('Tidy origin'), { pause: 1500 })
    await park(p)
  })

scenes.remotesDialog = (page) =>
  stills(page, 'remotes-dialog', async (p) => {
    await remotesPanel(p)
    await click(p, 'button[aria-label="Manage remotes"]', { pause: 700 })
    await click(p, `::-p-xpath(//li[.//span[contains(@class,'name') and normalize-space(.)='origin']]//button[normalize-space(.)='Edit'])`, { pause: 1000 })
    // The form is under the list: bring its fetch rules and push URLs into view.
    await toLegend(p, 'Fetching')
    await park(p)
  })

scenes.pushing = (page) =>
  stills(page, 'settings-pushing', async (p) => {
    await remotesPanel(p)
    await p.keyboard.down('Control')
    await p.keyboard.press(',')
    await p.keyboard.up('Control')
    await p.waitForSelector('nav[aria-label="Settings sections"]', { timeout: 30000 })
    await sleep(800)
    await toSection(p, 'Pushing')
    await park(p)
  })

/** The graph alone, with the ruler at its right edge. */
scenes.ruler = (page) =>
  stills(
    page,
    'graph-ruler',
    async (p) => {
      await reset(p, ['tidewater'], { clean: true })
      await park(p)
    },
    async (p) => {
      const g = await (await p.$('.scroller')).boundingBox()
      return { x: g.x, y: g.y, width: g.width + 16, height: Math.min(g.height, 560) }
    },
  )

// ── Smart filters ───────────────────────────────────────────────────────────────────────

const FILTERS = `ul[aria-label="Smart filters"]`
/** A key in the Smart filters panel, and a value under it, by the names they show. */
const filterKey = (key) => `::-p-xpath(//ul[@aria-label='Smart filters']/li[@aria-level='1'][span[contains(@class,'name')][starts-with(normalize-space(.), ${JSON.stringify(key)})]])`
const filterValue = (key, value) =>
  `::-p-xpath(//ul[@aria-label='Smart filters']/li[@aria-level='1'][span[contains(@class,'name')][starts-with(normalize-space(.), ${JSON.stringify(key)})]]/following-sibling::li[@aria-level='2'][span[contains(@class,'name')][normalize-space(.)=${JSON.stringify(value)}]][1])`
const FILTER_STRIP = '[role=group][aria-label="Smart filter"]'
const filterMode = (mode) => `::-p-xpath(//div[@aria-label='What a filter does to other commits']/button[normalize-space(.)=${JSON.stringify(mode)}])`

/** Waits until the history's trailers are read. The panel offers, once for each repository,
 * to pin a label: that's answered here, so the panel shows its keys alone. */
async function trailersRead(p) {
  await waiting(() =>
    p.evaluate(async () => {
      const A = window.go.app.App
      const repo = (await A.RestoreSession()).tabs[0].path
      for (let i = 0; i < 450 && !(await A.TrailerStatus(repo)).done; i++) await new Promise((r) => setTimeout(r, 200))
      localStorage.setItem(`gitrevenge.pinOffer:${repo}`, '1')
    }),
  )
}

/** Opens the Smart filters panel. */
async function smartFilters(p, { pause = 400 } = {}) {
  await click(p, rail('Smart filters'), { pause })
  await waiting(() => p.waitForSelector(`${FILTERS} li.value`, { timeout: 60000 }))
  await sleep(500)
}

/** Pins trailer keys to the graph's rows, as the pin beside each in the panel does. */
async function pinKeys(p, keys) {
  await trailersRead(p)
  const pinned = await p.evaluate(async (keys) => {
    const A = window.go.app.App
    const repo = (await A.RestoreSession()).tabs[0].path
    let pins = []
    for (const key of keys) pins = await A.SetTrailerPin(repo, key, true)
    return pins.length
  }, keys)
  if (pinned !== keys.length) throw new Error(`pinned ${pinned} keys, wanted ${keys.join(', ')}`)
  await p.reload({ waitUntil: 'networkidle0' })
  await overlay(p)
  await p.waitForSelector('.scroller')
  await untilSettled(p, () => !!document.querySelector('.row.ref') && !document.body.innerText.includes('Loading history'))
  await sleep(1200)
}

/** Where a pinned key's chip is on the graph, which is drawn on a canvas: the first place the
 * pointer would be offered a filter. */
const chipAt = (p) =>
  p.evaluate(() => {
    const el = document.querySelector('.scroller')
    const b = el.getBoundingClientRect()
    for (let y = b.top + 24; y < b.bottom - 8; y += 4) {
      for (let x = b.left + 120; x < b.right - 40; x += 5) {
        el.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y, bubbles: true }))
        if (el.title.startsWith('Filter the graph to')) return { x: x + 14, y }
      }
    }
    return null
  })

scenes.smartFilters = (page) =>
  stills(
    page,
    'smart-filters-panel',
    async (p) => {
      await reset(p, ['tidewater'], { clean: true })
      await trailersRead(p)
      await smartFilters(p)
      await park(p)
    },
    { ...SIDEBAR, height: 640 },
  )

/** The graph filtered to the fixes, in one of a filter's two modes. */
async function fixes(p, mode) {
  await reset(p, ['tidewater'], { clean: true })
  await trailersRead(p)
  await smartFilters(p)
  await click(p, filterValue('Changelog', 'fixed'), { pause: 500 })
  await p.waitForSelector(FILTER_STRIP)
  if (mode !== 'Only these') {
    await click(p, filterMode(mode), { pause: 500 })
    // The whole history is loaded again, and the selected commit is found in it.
    await sleep(2500)
  }
  await untilSettled(p, () => !!document.querySelector('aside[aria-label="Commit details"] h2'))
  await sleep(700)
  await park(p)
}

scenes.smartFilterOnly = (page) => stills(page, 'smart-filter-only', (p) => fixes(p, 'Only these'))

scenes.smartFilterHighlight = (page) => stills(page, 'smart-filter-highlight', (p) => fixes(p, 'Highlight'))

scenes.smartFilterPinned = (page) =>
  stills(page, 'smart-filter-pinned', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await pinKeys(p, ['Changelog'])
    // Down past the branches still being worked on, to where main's commits follow one another:
    // those are the ones that say what kind of change they are.
    const g = await (await p.$('.scroller')).boundingBox()
    await p.mouse.move(g.x + g.width / 2, g.y + g.height / 2)
    await p.mouse.wheel({ deltaY: 620 })
    await sleep(600)
    await untilSettled(p)
    await park(p)
  })

/** Compact rows give a pinned key a column, when the graph has the room: the panel on the
 * right and the sidebar's panel are hidden for it. */
scenes.smartFilterCompact = (page) =>
  stills(page, 'smart-filter-compact', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await p.evaluate(() => window.go.app.App.SetGraphDensity('compact'))
    await pinKeys(p, ['Changelog'])
    await hidePanel(p)
    await palette(p, 'Hide the sidebar panel')
    await sleep(800)
    await untilSettled(p)
    await park(p)
  })

scenes.searchSuggest = (page) =>
  stills(
    page,
    'search-suggestions',
    async (p) => {
      await reset(p, ['tidewater'], { clean: true })
      await trailersRead(p)
      const box = await p.waitForSelector('::-p-aria(Search commits)')
      await box.click()
      await p.keyboard.type('reviewed-by:')
      await p.waitForSelector('[role=listbox][aria-label="Search suggestions"] [role=option] + [role=option]')
      await sleep(600)
    },
    async (p) => {
      const g = await (await p.$('.scroller')).boundingBox()
      return { x: g.x, y: 40, width: WIDTH - g.x, height: 420 }
    },
  )

scenes.trailerCare = (page) =>
  stills(page, 'trailer-care', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await trailersRead(p)
    await palette(p, 'Trailer care')
    await waiting(() => p.waitForSelector('[role=dialog] #care-keys', { timeout: 60000 }))
    await sleep(700)
    await park(p)
  })

scenes.changelogAnim = (page) =>
  animation(
    page,
    'read-the-changelog',
    async (p) => {
      await reset(p, ['tidewater'], { clean: true })
      await trailersRead(p)
    },
    async (p) => {
      await smartFilters(p, { pause: 900 })
      await sleep(600)
      // Every fix.
      await click(p, filterValue('Changelog', 'fixed'), { pause: 400 })
      await waiting(() => p.waitForSelector(FILTER_STRIP))
      await sleep(1700)
      // Of those, the ones that closed an issue.
      await keys(p, 'Ctrl+F', { hold: 400 })
      await type(p, 'has:closes', 90)
      await sleep(800)
      await keys(p, 'Enter', { hold: 1300 })
      await keys(p, 'Enter', { hold: 1300 })
      // Why this commit is here: the line the filter picked.
      const trailers = `::-p-xpath(//aside[@aria-label='Commit details']//button[@role='tab'][normalize-space(.)='Trailers'])`
      if (await p.$(trailers)) await click(p, trailers, { pause: 1800 })
      // The search is cleared, and the fixes are shown in place.
      await click(p, '::-p-aria(Search commits)', { pause: 200 })
      await p.keyboard.down('Control')
      await p.keyboard.press('a')
      await p.keyboard.up('Control')
      await p.keyboard.press('Delete')
      await p.keyboard.press('Escape')
      await sleep(500)
      await click(p, filterMode('Highlight'), { pause: 2000 })
      await click(p, `${FILTER_STRIP} button.btn.text`, { pause: 1100 })
      // Changelog on every row that has it.
      const key = await centre(p, filterKey('Changelog'))
      await glide(p, key.x, key.y)
      await sleep(500)
      await click(p, 'button.pin[aria-label^="Pin Changelog"]', { pause: 400 })
      await untilSettled(p)
      await sleep(1800)
      // And a chip filters to its value.
      const chip = await chipAt(p)
      if (!chip) throw new Error('no chip on the graph to click')
      await clickAt(p, chip.x, chip.y, { pause: 400 })
      await waiting(() => p.waitForSelector(FILTER_STRIP))
      await sleep(1800)
    },
  )

// ── Searching the code ────────────────────────────────────────────────────────────────
// Tidewater's map still labels the wind km/h, though the feed sends knots: the text these
// searches look for.

/** Find in files: km/h in the working tree, and public/map.js opened at the map's pin. */
scenes.findInFiles = (page) =>
  stills(page, 'find-in-files', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await p.keyboard.down('Control')
    await p.keyboard.down('Alt')
    await p.keyboard.press('f')
    await p.keyboard.up('Alt')
    await p.keyboard.up('Control')
    await p.waitForSelector('input[aria-label="Text to find"]', { visible: true })
    await type(p, 'km/h')
    await waiting(() => p.waitForFunction(() => / in \d+ files? · /.test(document.querySelector('.find .status')?.textContent ?? ''), { timeout: 30000 }))
    await click(p, '.find .row.line[title^="pin.title"]', { pause: 1200 })
    await hidePanel(p)
    await p.evaluate(() => document.activeElement?.blur())
    await park(p)
  })

const HISTORY_CHIP = 'button.open[aria-haspopup=dialog][aria-label^="Commits that"]'
const HISTORY_OPTIONS = '[role=dialog][aria-label="Change the history search"]'

/** Waits for the history search's line under the chips to read like re. */
const untilHistory = (p, re) =>
  waiting(() =>
    p.waitForFunction((src) => new RegExp(src).test(document.querySelector('.history-state')?.textContent?.trim() ?? ''), { timeout: 90000 }, re.source),
  )

/** Starts the history search for km/h from the search box's third row, and waits until its
 * line reads like until: by default, until it has searched the whole history and the graph,
 * which swaps in a filter's commits once they're loaded, shows what it found. */
async function historySearch(p, { until = /^Searched/ } = {}) {
  await click(p, '::-p-aria(Search commits)', { pause: 300 })
  await type(p, 'km/h')
  await click(p, '[aria-label="Search suggestions"] .row.history', { pause: 300 })
  // The box has emptied, and Escape folds it away.
  await p.keyboard.press('Escape')
  await untilHistory(p, until)
  if (until.source === '^Searched') {
    await untilSettled(p)
    await sleep(1500)
  }
}

/** Only these: the seven commits that brought km/h in or took it out, each with its mark, and
 * Show wind in knots selected, its Files list leading with where km/h changed. */
scenes.historySearchOnly = (page) =>
  stills(page, 'history-search-only', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await historySearch(p)
    await selectCommit(p, 'Show wind in knots')
    await showFiles(p)
    await waiting(() => p.waitForSelector('ul.changed-here li', { timeout: 30000 }))
    await sleep(800)
    await park(p)
  })

/** Highlight: everything, with the seven in ink, from the first of them down. */
scenes.historySearchHighlight = (page) =>
  stills(page, 'history-search-highlight', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await historySearch(p)
    await click(p, filterMode('Highlight'), { pause: 500 })
    // The whole history is loaded again.
    await sleep(2500)
    await untilSettled(p)
    await click(p, `${FILTER_STRIP} [aria-label="Next match"]`, { pause: 1200 })
    await untilSettled(p)
    // With the focus in the graph, the selected row shows its actions over the subject.
    await p.evaluate(() => document.activeElement?.blur())
    await park(p)
  })

/** The timeline focused on src/alerts/ from the palette (#1063): the chip and the count in the
 * bar, the folder's commits on their lanes, and branches whose tips changed nothing there
 * labelled, faded, where they last did. The panels step aside so the bar has room for the chip. */
scenes.pathFocus = (page) =>
  stills(page, 'path-focus', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await hidePanel(p)
    await palette(p, 'Hide the sidebar panel')
    await palette(p, 'Focus the timeline on a folder or file')
    const box = await p.waitForSelector('::-p-aria(Folder or file)')
    await box.type('src/alerts/')
    await sleep(600)
    await p.keyboard.press('Enter')
    await p.waitForSelector('.focus-name')
    // The labels and the whole history's count arrive beside the load. At this width the count
    // is in the search field (#1072).
    await untilSettled(
      p,
      () => !document.body.innerText.includes('Loading history') && /commits/i.test(document.querySelector('.graph-tools .meta')?.textContent || document.querySelector('.graph-tools input')?.placeholder || ''),
    )
    await sleep(1500)
    await p.evaluate(() => document.activeElement?.blur())
    await park(p)
  })

/** The chip's options, with a count beside each way a commit can count: each shows once a
 * search that way has finished, so it's searched with -G, then with -S again. */
scenes.historySearchOptions = (page) =>
  stills(
    page,
    'history-search-options',
    async (p) => {
      await reset(p, ['tidewater'], { clean: true })
      await historySearch(p)
      for (const [way, kept] of [[1, '8 '], [0, '7 ']]) {
        await click(p, HISTORY_CHIP, { pause: 400 })
        const radios = await p.$$(`${HISTORY_OPTIONS} input[type=radio]`)
        await radios[way].click()
        await click(p, `${HISTORY_OPTIONS} button[type=submit]`, { pause: 400 })
        await waiting(() =>
          p.waitForFunction(
            (kept) =>
              document.querySelector('.history-state')?.textContent?.trim().startsWith('Searched') &&
              document.querySelector('[role=group][aria-label="Smart filter"] [role=status]')?.textContent?.trim().startsWith(kept),
            { timeout: 60000 },
            kept,
          ),
        )
      }
      await untilSettled(p)
      await sleep(1000)
      await click(p, HISTORY_CHIP, { pause: 600 })
      await p.waitForSelector(HISTORY_OPTIONS, { visible: true })
      await park(p)
    },
    (p) =>
      p.evaluate(
        (options) => {
          const strip = document.querySelector('[role=group][aria-label="Smart filter"]').getBoundingClientRect()
          const box = document.querySelector(options).getBoundingClientRect()
          const x = Math.max(0, Math.min(strip.left, box.left) - 12)
          const y = Math.max(0, strip.top - 10)
          return { x, y, width: Math.max(box.right, strip.left + 420) + 24 - x, height: box.bottom + 20 - y }
        },
        HISTORY_OPTIONS,
      ),
  )

/** A history search under way, with how far back it has got and Stop: the graph's column. */
scenes.historySearchRunning = (page) =>
  stills(
    page,
    'history-search-running',
    async (p) => {
      await reset(p, ['tidewater'], { clean: true })
      // Tidewater's 1,500 commits take under half a second, too quick to catch. A textconv that
      // only copies a file (cat) changes nothing a search finds, but git starts it for each
      // version of a file under src/ it reads, which makes the search take about 12 seconds.
      // The newest 250 commits are done in about 5 and hold all seven, and the next 500 take
      // about 4 more: the shot is of that moment, seven found, how far back that is, and the
      // older history still being searched.
      run('git', ['-C', REPO, 'config', 'diff.slow.textconv', 'cat'])
      mkdirSync(path.join(REPO, '.git', 'info'), { recursive: true })
      writeFileSync(path.join(REPO, '.git', 'info', 'attributes'), 'src/** diff=slow\n')
      await historySearch(p, { until: /^Searching… .*back to/ })
      // What it has found so far is in the graph once its reload swaps in.
      await waiting(() =>
        p.waitForFunction(
          () => {
            const rows = Number(document.querySelector('.scroller')?.getAttribute('aria-rowcount'))
            return rows >= 7 && rows < 20
          },
          { timeout: 30000 },
        ),
      )
      await sleep(400)
      await park(p)
      const line = await p.evaluate(() => document.querySelector('.history-state')?.textContent?.trim() ?? '')
      if (!line.startsWith('Searching…')) throw new Error(`the search ended before the shot: ${line}`)
    },
    async (p) => {
      const g = await (await p.$('.scroller')).boundingBox()
      return { x: g.x, y: 40, width: g.width, height: 430 }
    },
  )

// ── Big repositories (#935) ───────────────────────────────────────────────────────────

/** A clone of the demo that holds less than the whole repository, as a big one might: its last
 * 25 commits, file contents only when needed, docs/ and src/ written, main alone. Made with
 * git from tidewater, served over file:// as from a server. */
const SLIM = path.win32.join(DEMO, 'tidewater-slim')
const slimURL = () => `file:///${REPO.replace(/\\/g, '/')}`

function slimClone() {
  rmSync(SLIM, { recursive: true, force: true })
  run('git', ['-C', REPO, 'config', 'uploadpack.allowFilter', 'true'])
  run('git', ['clone', '-q', '--depth', '25', '--filter=blob:none', '--sparse', '--single-branch', slimURL(), SLIM])
  run('git', ['-C', SLIM, 'sparse-checkout', 'set', 'docs', 'src'])
}

/** Types into a field in place of what's there (the dialog fills some in). */
async function replaceIn(p, selector, text) {
  await click(p, selector)
  await p.keyboard.down('Control')
  await p.keyboard.press('a')
  await p.keyboard.up('Control')
  await type(p, text, 0)
}

/** Opens the slim clone alone, after a reset, and waits for its graph. */
async function openSlim(p) {
  await reset(p, [])
  slimClone()
  await p.evaluate(async (dir) => {
    const A = window.go.app.App
    await A.OpenRepo(dir)
    await A.SetActiveRepo(dir)
  }, SLIM)
  await p.reload({ waitUntil: 'networkidle0' })
  await overlay(p)
  await p.waitForSelector('.scroller')
  await untilSettled(p, () => !!document.querySelector('.row.ref') && !document.body.innerText.includes('Loading history'))
}

scenes.cloneOptions = (page) =>
  stills(page, 'clone-options', async (p) => {
    await reset(p, [])
    await click(p, byText('Clone a repository'), { pause: 500 })
    await click(p, '[role=dialog] input[placeholder^="https://"]')
    // A made-up address: with every branch chosen, nothing asks it anything.
    await type(p, 'https://github.com/tidewater-weather/tidewater.git', 0)
    await replaceIn(p, '[role=dialog] input[placeholder="Choose a folder"]', DEMO)
    await click(p, byText('Options'), { pause: 400 })
    await click(p, '[role=dialog] input[value="depth"]')
    await replaceIn(p, '[role=dialog] input[aria-label="How many commits"]', '1000')
    await click(p, '[role=dialog] input[value="partial"]')
    await click(p, '[role=dialog] input[value="some"]')
    await p.evaluate(() => document.activeElement?.blur())
    await park(p)
  })

scenes.cloneFolders = (page) =>
  stills(page, 'clone-folders', async (p) => {
    await reset(p, [])
    const into = path.win32.join(DEMO, 'tidewater-folders')
    rmSync(into, { recursive: true, force: true })
    await click(p, byText('Clone a repository'), { pause: 500 })
    await click(p, '[role=dialog] input[placeholder^="https://"]')
    await type(p, slimURL(), 0)
    await replaceIn(p, '[role=dialog] input[placeholder="Choose a folder"]', DEMO)
    await replaceIn(p, '[role=dialog] label.form-field:nth-of-type(3) input', 'tidewater-folders')
    await click(p, byText('Options'), { pause: 400 })
    await click(p, '[role=dialog] input[value="some"]')
    await click(p, byText('Next: choose folders'), { pause: 400 })
    await waiting(() => p.waitForSelector('[role=dialog] .folders input[type=checkbox]', { timeout: 60000 }))
    // The site and the docs, and src's alerts with them.
    for (const folder of ['docs/', 'public/']) {
      await click(p, `::-p-xpath(//ul[contains(@class,'folders')]//label[normalize-space(.)=${JSON.stringify(folder)}]/input)`)
    }
    await park(p)
  })

scenes.thisClone = (page) =>
  stills(
    page,
    'this-clone',
    async (p) => {
      await openSlim(p)
      await click(p, rail('Repository'), { pause: 300 })
      await p.waitForSelector('section[aria-labelledby^="this-clone"]', { timeout: 30000 })
      await sleep(500)
      await park(p)
    },
    { ...SIDEBAR, height: 600 },
  )

scenes.shallowEdge = (page) =>
  stills(page, 'shallow-edge', async (p) => {
    await openSlim(p)
    // To the end of the history, where the band is.
    const g = await (await p.$('.scroller')).boundingBox()
    await p.mouse.move(g.x + g.width / 2, g.y + g.height / 2)
    for (let i = 0; i < 40; i++) {
      await p.mouse.wheel({ deltaY: 2000 })
      await sleep(40)
    }
    await p.waitForSelector('[role=note][aria-label="Where this history stops"]', { timeout: 30000 })
    await sleep(600)
    await park(p)
  })

scenes.partialDownload = (page) =>
  stills(page, 'partial-download', async (p) => {
    await openSlim(p)
    // Over file:// a download is too quick to see: the "server" packs slowly for this scene,
    // for less time than the next reset waits for the folder to be free.
    const hook = path.join(work, 'slow-pack.sh')
    writeFileSync(hook, 'sleep 10\nexec "$@"\n')
    run('git', ['config', '-f', path.win32.join(DEMO, 'gitconfig'), 'uploadpack.packObjectsHook', `sh ${hook.replace(/\\/g, '/')}`])
    try {
      // A recent commit: its file's earlier version was never downloaded.
      await selectCommit(p, 'Show wind in knots')
      await showFiles(p)
      await click(p, file('src/feed.js'), { pause: 400 })
      await waiting(() => p.waitForFunction(() => document.body.innerText.includes('Downloading…'), { timeout: 30000 }))
      await sleep(500)
      await park(p)
    } finally {
      run('git', ['config', '-f', path.win32.join(DEMO, 'gitconfig'), '--unset', 'uploadpack.packObjectsHook'])
    }
  })

scenes.about = (page) =>
  stills(page, 'about', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await palette(p, 'About Git Revenge')
    await park(p)
  })

// ── Selecting several commits, and patches (#1018-#1025) ──────────────────────────────

const READING_TIMES = ['Keep the time each reading was taken', 'Mark a reading stale after half an hour', 'Lower the wind alert to 55 km/h, as the harbour master asked']

/** Selects feature/reading-times' three commits, one line. The rows are drawn on a canvas, so
 * they're clicked where they are. The newest is found by searching, which brings the other two
 * on screen below it. Clicking a row on screen doesn't scroll the graph, so clicks step down
 * from it, each saying through the panel which commit is there, until all three are found. */
async function selectReadingTimes(p) {
  const s = await (await p.$('.scroller')).boundingBox()
  const x = s.x + Math.min(s.width / 2, 360)
  const subject = () => p.evaluate(() => document.querySelector('[aria-label="Commit details"] h2')?.textContent?.trim() ?? '')
  await selectCommit(p, READING_TIMES[2])
  const card = await (await p.waitForSelector('.row-actions', { visible: true })).boundingBox()
  const found = {}
  for (let y = card.y + card.height / 2; y < s.y + s.height - 10 && Object.keys(found).length < 3; y += 14) {
    await p.mouse.click(x, y)
    await sleep(250)
    const at = await subject()
    if (READING_TIMES.includes(at) && !(at in found)) found[at] = y
  }
  const at = READING_TIMES.map((name) => found[name])
  if (at.some((y) => y === undefined)) throw new Error(`found: ${Object.keys(found).join(' | ')}`)
  await clickAt(p, x, at[0], { pause: 300 })
  await p.keyboard.down('Control')
  for (const y of at.slice(1)) await clickAt(p, x, y, { pause: 300 })
  await p.keyboard.up('Control')
  await p.waitForFunction(() => document.body.innerText.includes('one line of history'), { timeout: 15000 })
  await sleep(1500)
}

scenes.selection = (page) =>
  stills(page, 'selection', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await selectReadingTimes(p)
    await park(p)
  })

scenes.savePatches = (page) =>
  stills(page, 'save-patches', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await click(p, sidebarRef('reading-times'), { button: 'right', pause: 400 })
    await click(p, byText('Save feature/reading-times as patches…'), { pause: 600 })
    await p.waitForFunction(() => document.querySelector('[role=dialog] ol.commits li'), { timeout: 15000 })
    await replaceIn(p, '[role=dialog] input[aria-label="Into folder"]', path.win32.join(DEMO, 'patches'))
    await p.evaluate(() => document.activeElement?.blur())
    await sleep(400)
    await park(p)
  })

/** Git with the demo's global config, as the app runs it. */
function demoGit(args) {
  return execFileSync('git', ['-C', REPO, ...args], { encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: path.win32.join(DEMO, 'gitconfig') } })
}

/**
 * Opens text in the patches preview through Apply the patch on the clipboard, the one way in
 * that needs no file dialog. The clipboard is the system's: its text is kept first, and put
 * back after only if it still holds this text, so anything copied meanwhile stays. Anything
 * on it that isn't text is lost.
 */
async function fromClipboard(p, text) {
  const dir = path.join(work, 'clipboard')
  mkdirSync(dir, { recursive: true })
  const kept = path.join(dir, 'kept.txt')
  const mine = path.join(dir, 'patch.txt')
  writeFileSync(mine, text)
  const ps = (script) => execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8' })
  ps(`$t = Get-Clipboard -Raw; [IO.File]::WriteAllText('${kept}', [string]$t)`)
  try {
    ps(`Set-Clipboard -Value ([IO.File]::ReadAllText('${mine}'))`)
    await palette(p, 'Apply the patch on the clipboard')
    await p.waitForSelector('[role=dialog]', { timeout: 20000 })
  } finally {
    const now = ps('Get-Clipboard -Raw') ?? ''
    if (now.replace(/\r\n/g, '\n').trim() === text.replace(/\r\n/g, '\n').trim()) {
      // An empty clipboard goes back to empty: Set-Clipboard won't take an empty string.
      ps(`$t = [IO.File]::ReadAllText('${kept}'); if ($t) { Set-Clipboard -Value $t } else { Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Clipboard]::Clear() }`)
    }
    rmSync(dir, { recursive: true, force: true })
  }
}

scenes.applySeries = (page) =>
  stills(page, 'apply-series', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await fromClipboard(p, demoGit(['format-patch', '--stdout', 'main..feature/reading-times']))
    // Each row fills in as its try finishes.
    await p.waitForFunction(() => !document.body.innerText.includes('Trying them'), { timeout: 30000 })
    // The dialog focuses its first box as it opens: no focus ring in the picture.
    await p.evaluate(() => document.activeElement?.blur())
    await sleep(600)
    await park(p)
  })

scenes.applyStrip = (page) =>
  stills(page, 'apply-strip', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    const mbox = path.join(work, 'reading-times.mbox')
    writeFileSync(mbox, demoGit(['format-patch', '--stdout', 'main..feature/reading-times']))
    // Started in a terminal, as the strip says it can be: it stops at patch 1's conflict.
    try {
      demoGit(['am', '--3way', mbox])
    } catch {
      // git am stops with a conflict, which is the point.
    }
    await p.waitForFunction(() => document.body.innerText.includes('Stopped at patch 1 of 3'), { timeout: 20000 })
    await sleep(1200)
    await park(p)
  })

scenes.applyDiff = (page) =>
  stills(page, 'apply-diff', async (p) => {
    await reset(p, ['tidewater'], { clean: true })
    await fromClipboard(p, demoGit(['diff', 'main...feature/offline-cache']))
    await p.waitForFunction(() => !document.body.innerText.includes('Trying each file'), { timeout: 30000 })
    await p.evaluate(() => document.activeElement?.blur())
    await sleep(600)
    await park(p)
  })

// ── Two versions of a branch (#1038-#1041) ────────────────────────────────────────────

/** Rebases feature/offline-cache onto main with its fixup folded in, from the command line,
 * as someone would before force-pushing it, then opens the demo. Its reflog then has the tip
 * from before the rebase, which the branch's menu offers. The rebase runs before the app opens
 * the demo: run after, the app redraws as it notices, and closes a menu opened meanwhile. */
async function autosquashed(p) {
  const rebase = () =>
    execFileSync('git', ['-C', REPO, 'rebase', '-q', '-i', '--autosquash', 'main', 'feature/offline-cache'], {
      stdio: 'pipe',
      env: { ...process.env, GIT_CONFIG_GLOBAL: path.win32.join(DEMO, 'gitconfig'), GIT_SEQUENCE_EDITOR: 'true' },
    })
  await reset(p, ['tidewater'], { clean: true, then: rebase })
  await sleep(600)
}

/** The branch's menu, at Compare with an earlier version's submenu. */
async function compareMenu(p) {
  await click(p, sidebarRef('offline-cache'), { button: 'right', pause: 600 })
  await click(p, byText('Compare with an earlier version'), { pause: 700 })
  await p.waitForSelector(byText('Before the rebase'), { visible: true })
}

/** The comparison of feature/offline-cache with itself before the rebase, in the panel. */
async function compared(p) {
  await autosquashed(p)
  await compareMenu(p)
  await click(p, byText('Before the rebase'), { pause: 800 })
  await p.waitForFunction(() => document.querySelector('aside.versions ol.rows li'), { timeout: 30000 })
  await sleep(600)
}

const versionRow = (subject) => `::-p-xpath(//aside[contains(@class,'versions')]//button[contains(normalize-space(.), ${JSON.stringify(subject)})])`

/** The changed pair open in the diff area, with the sidebar out of its way. */
async function changedPair(p) {
  await compared(p)
  await click(p, '[aria-label="Hide the sidebar panel"]', { pause: 500 })
  await click(p, versionRow('Cache the last reading from each station'), { pause: 800 })
  await p.waitForSelector('section.pair [role=table]')
  await sleep(500)
}

scenes.versionsMenu = (page) =>
  stills(page, 'versions-menu', async (p) => {
    await autosquashed(p)
    await compareMenu(p)
    await park(p)
  })

scenes.versions = (page) =>
  stills(page, 'versions', async (p) => {
    await compared(p)
    await park(p)
  })

scenes.versionPair = (page) =>
  stills(page, 'version-pair', async (p) => {
    await changedPair(p)
    await park(p)
  })

scenes.versionPairSide = (page) =>
  stills(page, 'version-pair-side', async (p) => {
    await changedPair(p)
    await click(p, `::-p-xpath(//div[@aria-label='How to read it']/button[normalize-space(.)='Side by side'])`, { pause: 600 })
    await p.evaluate(() => document.activeElement?.blur())
    await p.waitForSelector('section.pair .side')
    await park(p)
  })

// ── Main ──────────────────────────────────────────────────────────────────────────────

mkdirSync(out, { recursive: true })
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })

// The scenes call the Go API as window.go.app.App.Method(...), as Wails 2 let a browser do.
// Wails 3's bindings are modules inside the app's bundle, so this stands in for them: a call
// by name to /wails/runtime, which is what the bindings send.
function goAPI() {
  async function call(method, args) {
    const res = await fetch('/wails/runtime', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-wails-client-id': 'screenshots' },
      body: JSON.stringify({ object: 0, method: 0, args: { 'call-id': crypto.randomUUID(), methodName: `github.com/git-revenge/gitrevenge/internal/app.App.${method}`, args } }),
    })
    const text = await res.text()
    if (!res.ok) {
      let message = text
      try {
        message = JSON.parse(text).message ?? text
      } catch {}
      throw new Error(`${method}: ${message}`)
    }
    return text && (res.headers.get('Content-Type') ?? '').includes('application/json') ? JSON.parse(text) : text || undefined
  }
  // The demo has git settings that run programs, so since 1.2.2 the app opens it only once
  // told it may (#1237). The script made the demo itself: trust it whenever it opens it.
  const openRepo = async (path) => {
    await call('TrustRepo', [path])
    return call('OpenRepo', [path])
  }
  window.go = { app: { App: new Proxy({}, { get: (_, method) => (method === 'OpenRepo' ? openRepo : (...args) => call(String(method), args)) }) } }
}

const browser = await puppeteer.connect({
  browserURL: APP_DEBUG,
  defaultViewport: { width: WIDTH, height: HEIGHT, deviceScaleFactor: 2 },
}).catch((e) => {
  throw new Error(`can't reach the app at ${APP_DEBUG} (${e.message}). See the top of this file.`)
})
try {
  const page = (await browser.pages()).find((p) => /^https?:\/\/wails\.localhost/.test(p.url()))
  if (!page) throw new Error(`no Git Revenge window at ${APP_DEBUG}`)
  await page.evaluateOnNewDocument(goAPI)
  // What Chrome's --hide-scrollbars did, for the app's own window.
  await (await page.createCDPSession()).send('Emulation.setScrollbarsHidden', { hidden: true })
  // The demo is dated in UTC: shown in UTC, its times read as written, wherever they're taken.
  await page.emulateTimezone('UTC')
  await page.reload({ waitUntil: 'networkidle0' })
  // Scenes close tabs and delete recent repositories: never let them near a session in use.
  const global = await page.evaluate(() => window.go.app.App.GitConfigScopes('').then((s) => s.global))
  if (path.win32.resolve(global).toLowerCase() !== path.win32.join(DEMO, 'gitconfig').toLowerCase()) {
    throw new Error(`the app reads global config from ${global}, so it looks like a session in use. See the top of this file.`)
  }
  const wanted = process.argv.slice(2)
  const unknown = wanted.filter((name) => !scenes[name])
  if (unknown.length) throw new Error(`no scene named ${unknown.join(', ')}; there are: ${Object.keys(scenes).join(', ')}`)
  // A scene that fails is reported and the rest still run, since a full run takes over an hour.
  const failed = []
  for (const [name, scene] of Object.entries(scenes)) {
    if (wanted.length && !wanted.includes(name)) continue
    console.log(name)
    try {
      await scene(page)
    } catch (e) {
      await page.screenshot({ path: path.join(work, `failed-${name}.png`) }).catch(() => {})
      console.error(`  failed: ${e.message}
  the page is in ${path.join(work, `failed-${name}.png`)}`)
      failed.push(name)
      await page.keyboard.press('Escape').catch(() => {})
    }
  }
  if (failed.length) {
    console.error(`failed: ${failed.join(' ')}`)
    process.exitCode = 1
  }
} finally {
  // Leave the app running: it's yours, and closing it would end its dev runner.
  await browser.disconnect()
}
