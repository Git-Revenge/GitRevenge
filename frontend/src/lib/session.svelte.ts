import {
  ChooseAndOpenRepo,
  CloseRepo,
  OpenRepo,
  RecentRepos,
  RemoveRecentRepo,
  RepoInfo,
  RestoreSession,
  SetActiveRepo,
  Init,
  RepoRelative,
  ResolveCommit,
  TakeCommandLine,
  TakeProblem,
  TakeTrustQuestion,
  TrustRepo,
} from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
import type * as app from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/models.js'
import { errorText } from './errors'
import { onBackend, type BackendEvents } from './events'
import { fromText, type Problem } from './problem'
import { forgetRepoReads } from './repoReads'
import { cmdlineAsks } from './cmdlineAsk.svelte'
import { commands } from './commands.svelte'
import { findAsk } from './find/findAsk.svelte'

/** Open tabs, the active tab and recent repos, mirrored from the Go session manager. */
class Session {
  tabs = $state<app.RepoTab[]>([])
  /** Path of the active tab, or '' for the start page. */
  active = $state('')
  recent = $state<app.RecentRepo[]>([])
  /** The error the banner is showing, or null. */
  problem = $state<Problem | null>(null)

  /** The banner's error as text, or ''. Setting it shows that text, and '' clears the banner. */
  get error(): string {
    return this.problem?.text ?? ''
  }

  set error(text: string) {
    this.problem = text ? fromText(text) : null
  }
  /** Per-repo counter bumped on every change on disk; views re-fetch when it moves. Only the
   * repository on screen is watched, so it only moves for that one: a tab that's switched to
   * reads everything as its view opens. */
  revision = $state<Record<string, number>>({})
  /** The same, for a view that only cares about the repository's git config. Most changes
   * are saves in the working tree, which that view can sit out. */
  configRevision = $state<Record<string, number>>({})
  /** Per-repo counter bumped when its undo or redo history changes. */
  undoRevision = $state<Record<string, number>>({})
  /** Branches whose work is already on another branch, by repository and name, with that
   * branch. It fills in after the branches load, since checking takes a while. */
  merged = $state<Record<string, Record<string, string>>>({})
  /** The active value for the Git Config tab; never a repository path. */
  configTabId = $state('gitrevenge:gitconfig')
  /** The config file the Git Config tab had selected last session, or '' if it was closed. */
  savedConfigTab = ''
  /** The active value for the Insights tab; never a repository path. */
  insightsTabId = $state('gitrevenge:insights')
  /** The Insights tab's scope last session ("repo:…" or "group:…"), or '' if it was closed. */
  savedInsightsTab = ''
  /** The active value for the Ignore rules tab; never a repository path. */
  ignoreTabId = $state('gitrevenge:ignore')
  /** The repository the Ignore rules tab showed last session, or '' if it was closed. */
  savedIgnoreTab = ''
  /** The active value for the People tab; never a repository path. */
  peopleTabId = $state('gitrevenge:people')
  /** The repository the People tab showed last session, or '' if it was closed. */
  savedPeopleTab = ''

  activeTab = $derived(this.tabs.find((t) => t.path === this.active))

  async restore() {
    this.listen()
    await this.restoreTabs()
    // Then what the command line asked for, which ends up the tab on screen (#1327, #1329).
    this.restored = true
    await this.openNamed()
  }

  /** Reopens last session's tabs. */
  private async restoreTabs() {
    const st = await this.run(() => RestoreSession())
    if (!st) return
    this.tabs = st.tabs ?? []
    this.configTabId = st.configTabId
    this.savedConfigTab = st.configTab
    this.insightsTabId = st.insightsTabId
    this.savedInsightsTab = st.insightsTab
    this.ignoreTabId = st.ignoreTabId
    this.savedIgnoreTab = st.ignoreTab
    this.peopleTabId = st.peopleTabId || this.peopleTabId
    this.savedPeopleTab = st.peopleTab ?? ''
    this.active = st.active
    const failed = st.failed ?? []
    if (failed.length > 0) {
      this.error = `Couldn't reopen: ${failed.map((f) => f.path).join(', ')}`
    }
    await this.refreshRecent()
  }

  /** Follows what the backend says changed: files on disk, undo history, git config. */
  listen() {
    onBackend('repo:changed', (c) => void this.onChange(c))
    // The watcher can report an operation before its undo entry exists, so undo history
    // has its own event.
    onBackend('undo:changed', (c) => {
      this.undoRevision[c.path] = (this.undoRevision[c.path] ?? 0) + 1
    })
    // Global and included config apply to every repository, so a change refreshes them all:
    // signing, identity, and pull and merge defaults are read again.
    // Another gitrevenge command handed this window its paths.
    onBackend('cmdline:open', () => void this.openNamed())
    onBackend('gitconfig:changed', () => {
      for (const t of this.tabs) {
        this.revision[t.path] = (this.revision[t.path] ?? 0) + 1
        this.configRevision[t.path] = (this.configRevision[t.path] ?? 0) + 1
      }
    })
  }

  async choose() {
    const tab = await this.opening(() => ChooseAndOpenRepo())
    if (tab) this.add(tab)
  }

  async open(path: string) {
    await this.openTab(path)
  }

  /** Opens the repository holding path, or switches to it, and returns its tab; or nothing,
   * when it couldn't be opened or asks the trust question first. */
  private async openTab(path: string): Promise<app.RepoTab | undefined> {
    const tab = await this.opening(() => OpenRepo(path))
    if (tab) this.add(tab)
    return tab
  }

  /**
   * A repository that wasn't opened because its own git config or hooks would run programs,
   * and what they are, for TrustDialog to ask about. Nothing has run in it yet.
   */
  trustQuestion = $state<app.TrustQuestion | null>(null)

  /** Opens a repository. If the app refused it for want of trust, that's a question to ask,
   * not an error to show. */
  private async opening<T>(fn: () => Promise<T>): Promise<T | undefined> {
    try {
      return await fn()
    } catch (e) {
      const question = await TakeTrustQuestion().catch(() => null)
      if (!question) return this.run(() => Promise.reject(e))
      this.trustQuestion = question
      return undefined
    }
  }

  /** The user agrees: remember that, and open the repository. */
  async trustAndOpen() {
    const question = this.trustQuestion
    if (!question) return
    this.trustQuestion = null
    const held = this.held
    this.held = null
    const trusted = await this.run(() => TrustRepo(question.path).then(() => true))
    // A command line's request that waited on the question is done now, from the start.
    if (trusted && held) this.named.unshift(held)
    else if (trusted) await this.open(question.path)
    await this.openNext()
  }

  /** The user doesn't: the repository stays closed, and nothing in it has run. */
  declineTrust() {
    this.trustQuestion = null
    this.held = null
    void this.openNext()
  }

  /** Requests from the command line not done yet (#1327, #1329). */
  private named: app.Request[] = []
  /** The request whose repository the trust question is about. */
  private held: app.Request | null = null
  /** Whether last session's tabs are back, before which requests wait. */
  private restored = false
  /** Whether openNext is working through the requests. */
  private openingNamed = false

  /** Does what the command line asked for: as the app starts, and when another gitrevenge
   * command hands this window its requests (#1327, #1329). */
  async openNamed() {
    if (!this.restored) return
    this.named.push(...((await this.run(() => TakeCommandLine())) ?? []))
    await this.openNext()
  }

  /** Does the requests one at a time, in order, so the last one's tab is on screen. One that
   * asks the trust question holds the rest until it's answered. A request that fails keeps
   * its message in the banner, which opening the next one would otherwise clear. */
  private async openNext() {
    if (this.openingNamed) return
    this.openingNamed = true
    let failed: Problem | null = null
    try {
      while (this.named.length > 0 && !this.trustQuestion) {
        const before = this.problem
        const r = this.named.shift()!
        await this.request(r)
        if (this.trustQuestion) this.held = r
        if (this.problem && this.problem !== before) failed = this.problem
      }
    } finally {
      this.openingNamed = false
    }
    if (failed && !this.problem) this.problem = failed
  }

  /** Does one request from the command line. */
  private async request(r: app.Request) {
    switch (r.kind) {
      case 'open':
        await this.open(r.path)
        return
      case 'problem':
        this.error = r.problem ?? ''
        return
      case 'clone':
        commands.openClone(r.url ?? '', r.path)
        return
      case 'init':
        await this.init(r.path)
        return
    }
    // The rest are done in a repository: the one holding the file, or the folder's.
    const named = r.kind === 'log' || r.kind === 'blame'
    const tab = await this.openTab(named ? folderOf(r.path) : r.path)
    if (!tab) return
    const path = tab.path
    switch (r.kind) {
      case 'log':
      case 'blame': {
        const file = await this.run(() => RepoRelative(path, r.path))
        if (file === undefined) return
        cmdlineAsks.add(r.kind === 'log' ? { path, kind: 'log', file } : { path, kind: 'blame', file, line: r.line ?? 0 })
        return
      }
      case 'show': {
        const commit = await this.run(() => ResolveCommit(path, r.rev ?? ''))
        if (commit) cmdlineAsks.add({ path, kind: 'show', commit })
        return
      }
      case 'apply':
        cmdlineAsks.add({ path, kind: 'apply', files: r.files ?? [] })
        return
      case 'search':
        findAsk.show(path, r.text ?? '')
        return
    }
  }

  /** gitrevenge init: creates a repository in dir and opens it. A folder that already is one
   * just opens, as git init leaves it as it was. */
  private async init(dir: string) {
    try {
      await this.open(await Init(dir, ''))
    } catch (e) {
      // Init's own words for a folder that already holds a .git.
      if (errorText(e).includes('already a git repository')) await this.open(dir)
      else await this.run(() => Promise.reject(e))
    }
  }

  async close(path: string) {
    const i = this.tabs.findIndex((t) => t.path === path)
    if (i < 0) return
    await this.run(() => CloseRepo(path))
    forgetRepoReads(path)
    this.tabs = this.tabs.filter((t) => t.path !== path)
    if (this.active === path) {
      // Same rule as the backend, which is watching that one now: select the tab that slid
      // into this position.
      this.active = this.tabs[Math.min(i, this.tabs.length - 1)]?.path ?? ''
      if (this.active) void this.refreshTab(this.active)
    }
  }

  /** Closes the tab on a worktree that's been removed, if there is one, and says if its folder
   * had to stay. Git and the app can spell a path differently, so they're compared loosely. */
  async closeRemoved(dir: string, leftover = '') {
    const key = (p: string) => p.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()
    const tab = this.tabs.find((t) => key(t.path) === key(dir))
    if (tab) await this.close(tab.path)
    if (leftover) this.error = `The worktree is gone, but its folder couldn't be deleted because something is using it: ${leftover}`
  }

  /** Switches of tab still on their way to the backend, in the order they were asked for. */
  private selecting: Promise<void> = Promise.resolve()

  /**
   * Switches to a tab. The backend watches only the repository on screen, so it's told first
   * and the view opens once it has started watching: everything the view reads as it opens is
   * then already covered, and nothing can change unseen in between. That's a few milliseconds.
   * Switches go to the backend one at a time, so the last tab asked for is the one it ends up
   * watching however fast they come.
   */
  select(path: string): Promise<void> {
    const switched = this.selecting.then(async () => {
      await this.run(() => SetActiveRepo(path))
      this.active = path
      // Its branch may have changed while it wasn't being watched.
      if (this.tabs.some((t) => t.path === path)) void this.refreshTab(path)
    })
    this.selecting = switched
    return switched
  }

  /** Reads a tab's label again. */
  private async refreshTab(path: string) {
    const tab = await RepoInfo(path).catch(() => null)
    if (!tab) return
    // The tabs may have moved or closed while that was being read.
    const i = this.tabs.findIndex((t) => t.path === path)
    if (i >= 0) this.tabs[i] = tab
  }

  async forget(path: string) {
    await this.run(() => RemoveRecentRepo(path))
    await this.refreshRecent()
  }

  async refreshRecent() {
    this.recent = (await this.run(() => RecentRepos())) ?? []
  }

  /** Handles a change detected on disk by the backend watcher. */
  private async onChange(c: BackendEvents['repo:changed']) {
    this.revision[c.path] = (this.revision[c.path] ?? 0) + 1
    if (c.kinds.includes('config')) this.configRevision[c.path] = (this.configRevision[c.path] ?? 0) + 1
    if (c.kinds.includes('head') || c.kinds.includes('refs')) {
      if (!this.tabs.some((t) => t.path === c.path)) return
      const tab = await this.run(() => RepoInfo(c.path))
      // Found again by its path: a tab closed while that was being read moves the ones after
      // it, and the answer would land on a neighbour.
      const i = this.tabs.findIndex((t) => t.path === c.path)
      if (tab && i >= 0) this.tabs[i] = tab
    }
  }

  private add(tab: app.RepoTab) {
    if (!this.tabs.some((t) => t.path === tab.path)) this.tabs.push(tab)
    this.active = tab.path
    this.error = ''
    void this.refreshRecent()
  }

  /** Runs a backend call, turning a rejection into the error banner. The backend keeps more
   * than the message for failures it understands: a headline, next steps and git's output. */
  async run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    try {
      return await fn()
    } catch (e) {
      const text = errorText(e)
      const known = await TakeProblem(text).catch(() => null)
      this.problem = known ? { ...known, actions: known.actions ?? [], text, retry: fn } : fromText(text)
      return undefined
    }
  }
}

/** The folder a file is in: C:\\src\\main.c's is C:\\src, and a drive's root keeps its slash. */
export function folderOf(file: string): string {
  const dir = file.replace(/[\\/][^\\/]*$/, '')
  if (dir === '') return file.startsWith('/') ? '/' : file
  return /^[A-Za-z]:$/.test(dir) ? dir + '\\' : dir
}

export const session = new Session()
