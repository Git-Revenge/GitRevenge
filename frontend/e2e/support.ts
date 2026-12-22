import { expect, type Page } from '@playwright/test'

/** What a test tells the stubbed backend. See harness.ts. */
export interface Scenario {
  /** Answers by App method name. Anything else answers null. */
  responses?: Record<string, unknown>
  /**
   * Answers that depend on an argument, by App method name: the argument at index, and the
   * answer for each of its values. They come before responses.
   */
  byArg?: Record<string, { index: number; answers: Record<string, unknown> }>
  /** Methods that fail, with their error message. */
  failures?: Record<string, string>
  /** Methods that take this long to answer, in milliseconds. */
  delays?: Record<string, number>
  graphRows?: number
  /** What gitrevenge clone <url> [<folder>] fills the clone dialog in with (#1329). */
  cloneAt?: { url: string; dir: string }
  /** The graph's rows as given, for a test about lanes; graphRows draws one straight lane. */
  graphData?: unknown[]
  /** Where Save as patches starts (#1021). */
  patchStart?: unknown
  /** What Save as an archive saves (#936): { rev, label }. */
  archive?: unknown
  /** The file of patches the apply preview opens on (#1022). */
  patchFile?: unknown
  /** For patchSources (#1025): no repository open, or one that isn't on screen. */
  tabs?: 'none' | 'other'
  /** The refs on each commit in the graph, by commit id. */
  graphRefs?: Record<string, unknown[]>
  selectedCommit?: string
  current?: string
  /** Dispatches shortcuts to commands, as the app does. */
  commandKeys?: boolean
  /** For the workingTree and repoView mounts: toasts, such as a stash's or a discard's Undo, are
   * shown. */
  toasts?: boolean
  /** For the diff mount: Settings open over the diff, to change how it's drawn (#1117). */
  withSettings?: boolean
  /** For the blame mount: the file's name today, when the blame is of an older name (#1082). */
  blameWriteAs?: string
  /** For the blame mount: the commit it's blamed at, "" for the work tree (#1083). */
  blameRev?: string
  /** The file whose diff is open in the working tree panel. */
  diffFile?: string
  /** What the diff view compares; a commit's file unless said. */
  diffTarget?: { mode: 'commit' | 'compare' | 'staged' | 'unstaged' | 'found'; file: string; commit?: string; oldPath?: string }
  /** What's checked out, as the tab shows it. */
  head?: string
  menuX?: number
  /** Which preview the preview dialog shows; a merge unless said. */
  previewKind?: 'merge' | 'rebase' | 'fold'
  /** What it's of, and how it's named: feature/metric-units unless said. */
  previewTarget?: string
  previewLabel?: string
  /** What the commit menu's mount says about folding the staged changes into its commit (#1238). */
  fold?: { on: boolean; head: boolean; why: string; foldWhy: string }
  theme?: 'light' | 'dark'
  /** The code's ground held dark or light, as Always dark or Always light set it; unset, it follows the theme. */
  codeGround?: 'dark' | 'light'
  /** The graph is under a smart filter that takes commits out. */
  sparse?: boolean
  /** The graph is under a smart filter that highlights: the rows to tick on its ruler. */
  highlight?: number[]
  /** The trailer keys pinned to the graph's rows, by ID, as the sidebar is told. */
  pinnedKeys?: string[]
  /** The trailer keys pinned to rows, in order, as the graph is told: Compact's columns. */
  pins?: { key: string; label: string }[]
  /** The chips of pinned keys on the graph's rows, by commit id. With them the graph is
   * given a filter to pick into. */
  graphChips?: Record<string, { key: string; keyLabel: string; value: string; label: string; kind: string }[]>
  /** The AI tools rows say helped, by commit id (#1366). */
  graphHelp?: Record<string, { tool: string; maker: string; name: string; kind: string; key: string; value: string }[]>
  /** The share of the history whose trailers aren't read yet, as the graph is told. */
  trailersUnread?: number
  /** The graph is given a smart filter to add to, so its search box suggests. */
  suggests?: boolean
  /** The graph is given Find in files, so its search box offers it (#980). */
  finds?: boolean
  /** The graph is given the history search, so its search box offers it (#982). */
  histories?: boolean
  /** The history search in the graph's filter, whose marks its rows show (#982). */
  graphHistory?: { key: string; found?: number; options: object }
  /** What the sidebar is told the diff area shows. */
  diffShown?: unknown
  /** The file the found-file view opens: a DiffTarget with mode 'found'. */
  foundTarget?: unknown
  /** The values the graph is filtered by, as the sidebar is told. */
  filterPicks?: { key: string; value: string }[]
  /** What the filter strip is given: the filter, the mode in force, and whether Only these is on offer. */
  filterStrip?: { filter: unknown; only?: boolean; onlyOffered?: boolean }
  /** Someone the People tab is opened on, as an author's card in the graph asks. */
  peopleAsk?: { person: unknown; pick: boolean }
  /** Gives the graph a working tree to show, with this many changed files. */
  wip?: { changes: number | null }
  /** Mounts the toolbar under the error banner, for the commands its actions run. */
  toolbar?: boolean
  /** For the repoView mount: the command palette, opened by window.__palette(). */
  palette?: boolean
  /** For the repoView, foundFile and blame mounts: the settings read first, as the app reads them
   * when it starts. */
  loadPrefs?: boolean
  /** For the settings mount: opened as something sends the user to a box there (#1236): the
   * section, the box and the line saying why. */
  settingsAt?: [string, string, string]
  /** A repository the backend won't open until it's trusted, and what it would ask (a TrustQuestion). */
  untrusted?: { path: string; name: string; findings: { kind: string; name: string; value: string; why: string; where: string; remote?: string }[] }
}

/** Opens one real component against the stub, and fails on any uncaught error. */
export async function open(page: Page, component: string, scenario: Scenario = {}): Promise<void> {
  page.on('pageerror', (e) => {
    throw e
  })
  await page.addInitScript((s) => Object.assign(window, { __scenario: s }), scenario)
  await page.goto(`/e2e/harness.html?mount=${component}`)
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true)
}

/** What the app calls Show in the file manager on the system the browser says it's on (#1236). */
export async function showIn(page: Page): Promise<string> {
  const platform = await page.evaluate(() => navigator.platform)
  return /^Win/.test(platform) ? 'Show in Explorer' : /Mac|iPhone|iPad/.test(platform) ? 'Show in Finder' : 'Show in the file manager'
}

export const calls = (page: Page, method: string) =>
  page.evaluate((m) => (window as unknown as { __calls: unknown[][] }).__calls.filter((c) => c[0] === m).map((c) => c.slice(1)), method)

export const events = (page: Page, name: string) =>
  page.evaluate((n) => (window as unknown as { __events: unknown[][] }).__events.filter((e) => e[0] === n).map((e) => e.slice(1)), name)

export interface RefOptions {
  head?: boolean
  branchKind?: string
  gone?: boolean
  ahead?: number
  behind?: number
  upstream?: string
  stackParent?: string
  stackParentMerged?: boolean
  hidden?: boolean
  focused?: boolean
  worktree?: string
  subject?: string
  commit?: string
  /** Labelled where its history last touched the focused path, its tip this many commits on (#1061). */
  later?: number
}

export function branch(short: string, options: RefOptions = {}) {
  return { name: `refs/heads/${short}`, short, kind: 'local', commit: `c-${short}`, head: false, upstream: '', ahead: 0, behind: 0, gone: false, ...options }
}

export const remote = (short: string, options: RefOptions = {}) => ({ ...branch(short, options), name: `refs/remotes/${short}`, kind: 'remote' })
export const tag = (short: string) => ({ ...branch(short), name: `refs/tags/${short}`, kind: 'tag' })

/** The visible rows of the sidebar's list, indented by depth. */
export const outline = (page: Page) =>
  page.locator('[role=tree] [role=treeitem]').evaluateAll((items) =>
    items.map((li) => {
      const level = Number(li.getAttribute('aria-level')) - 1
      const name = li.querySelector('.name')?.textContent ?? ''
      return '  '.repeat(level) + name + (li.getAttribute('aria-expanded') === null ? '' : '/')
    }),
  )

export const expectOutline = (page: Page, expected: string[]) => expect.poll(() => outline(page)).toEqual(expected)

/** Text smaller than the design system's 12px floor on the page, as "size text". */
export const textUnderFloor = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement
      if (!n.textContent?.trim() || !el || el.closest('.visually-hidden, script, style')) continue
      const size = parseFloat(getComputedStyle(el).fontSize)
      if (size < 12) out.push(size + ' ' + n.textContent.trim().slice(0, 30))
    }
    return out
  })

/** Chooses a view of the graph from the bar's view menu, by the name on its menu item. */
export async function pickView(page: Page, name: string | RegExp): Promise<void> {
  await page.getByRole('button', { name: /^Graph view/ }).click()
  await page.getByRole('menuitemradio', { name }).click()
}

/** A PDF of blank pages, as base64. */
export function blankPDF(pages: number): string {
  const kids = Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(' ')
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${pages} /Kids [${kids}] >>`, ...Array(pages).fill('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] >>')]
  let out = '%PDF-1.4\n'
  const at = objects.map((o, i) => {
    const start = out.length
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
    return start
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return btoa(out)
}
