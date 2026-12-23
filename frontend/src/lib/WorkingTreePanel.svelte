<script lang="ts" module>
  /** Unsent commit messages per repository, kept while switching tabs. A plain cache that is
   * never rendered, so it needn't be reactive. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const drafts = new Map<string, { summary: string; body: string }>()
  /** Repositories where the person set the case-clash notice aside, for this session. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const caseNoticeSeen = new Set<string>()
  /** The same for the notice about new files that clash by case on Windows and macOS. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const twinNoticeSeen = new Set<string>()
  import Empty from './ui/Empty.svelte'
  import Loading from './ui/Loading.svelte'
</script>

<script lang="ts">
  import {
    AddIgnore,
    PushedHead,
    PushedUndo,
    CommitChanges,
    CommitDetail,
    CommitTemplate,
    DiscardFiles,
    IgnoredFiles,
    IgnoreFileNames,
    LastCommitMessage,
    PreviewIgnore,
    RemoveIgnoreRule,
    RestoreIgnoreRule,
    StashAction,
    StashSave,
    StageFiles,
    StopIgnoring,
    UndoIgnore,
    UnstageFiles,
    TakeConflictSide,
    TrailerHints,
    Undo,
    UndoState,
    FormattingOnly,
  } from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
  import { prefs } from './prefs.svelte'
  import { repoReads } from './repoReads'
  import { copyText } from './native'
  import type * as app from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/models.js'
  import type * as git from '../../bindings/github.com/git-revenge/gitrevenge/internal/git/models.js'
  import type { DiffTarget } from './diff/DiffView.svelte'
  import { ofCommits } from './diff/target'
  import { commands, formatShortcut, isMac, provideCommands } from './commands.svelte'
  import { changeSets, COMMIT_COMMAND, COMMIT_KEYS } from './changeCommands'
  import { isTyping, matchesShortcut, parseShortcut } from './shortcuts'
  import { adjacentFile, FILTER_FROM, fileName, fileRows, moveOnFrom, readTreeChoice, type FileRow } from './fileList'
  import FileListTools from './FileListTools.svelte'
  import IgnoreDialog, { type IgnoreSubject } from './IgnoreDialog.svelte'
  import { ListWindow } from './listWindow.svelte'
  import { anchored, escapeName, extension, plural as count, sourceName, type IgnoreScope, type IgnoreTarget } from './ignore'
  import PushedUndoDialog from './PushedUndoDialog.svelte'
  import type { MenuItem } from './ContextMenu.svelte'
  import { focusPathItem } from './focusPathItem'
  import { fileItems, showItem } from './outside'
  import { gitConfig } from './gitconfig/config.svelte'
  import { tick, untrack } from 'svelte'
  import { appendTrailer, asPerson, trailerKeyChoices } from './trailers'
  import { untouched } from './commitTemplate'
  import { session } from './session.svelte'
  import { canStage, openSubmodule, submoduleNote, submoduleTitle } from './submodule'
  import { showDiscarded, toasts } from './toasts.svelte'
  import { diffTools, diffToolItems } from './difftool.svelte'
  import { ignoreRules } from './ignorerules/ignoreRules.svelte'
  import Icon, { type IconName } from './ui/Icon.svelte'
  import { roving } from './ui/roving'
  import InkButton from './ui/InkButton.svelte'

  let {
    path,
    openFile,
    current,
    onCommitted,
    onNewBranch,
    onMenu,
    head,
  }: {
    path: string
    openFile: (t: DiffTarget | null) => void
    /** The diff currently open, to highlight its file. */
    current?: DiffTarget | null
    onCommitted?: (id: string) => void
    /** Opens a menu at this position. */
    onMenu?: (items: MenuItem[], x: number, y: number) => void
    /** Offers to start a branch at HEAD. */
    onNewBranch?: () => void
    /** What's checked out, as the tab shows it: a branch, or "detached at …". Defaults to the
     * active tab's. */
    head?: string
  } = $props()

  let wt = $state<app.WorkingTree | null>(null)
  /**
   * A discard waiting for Yes, and where it was asked, which is where the question shows: on a
   * file's row, over the unstaged list for all of them, or in the bar for the selection (#1232).
   * The selection's takes what's selected when Yes is pressed, and ticking a row withdraws it.
   */
  let confirmDiscard = $state<{ at: 'file' | 'all'; paths: string[] } | { at: 'selection' } | null>(null)
  let busy = $state(false)
  /** The stash sheet is open, in place of the lists. */
  let stashing = $state(false)
  let stashMessage = $state('')
  /** The files ticked in the stash sheet, by path. */
  let stashPick = $state(new Set<string>())

  // Read once: the repo view is keyed by path, so this panel never switches repositories.
  // svelte-ignore state_referenced_locally
  const draft = drafts.get(path) ?? { summary: '', body: '' }
  let summary = $state(draft.summary)
  let body = $state(draft.body)
  let amend = $state(false)
  /** The description opens on request; a draft already has it open. */
  let showBody = $state(draft.body !== '')
  /** The draft set aside while amending, restored if amend is unticked. */
  let stash: { summary: string; body: string } | null = null

  $effect(() => {
    if (!amend) drafts.set(path, { summary, body })
  })

  /** The commit template the person's own git config names (#1237): an empty box starts from
   * it, as git's editor does. */
  let template = $state<git.CommitTemplate | null>(null)
  /** The box holds the template's message as the template left it: committing that would say
   * nothing of the commit, so it waits until something is said. */
  let unchanged = $derived(!amend && untouched(template, summary, body))

  /** Starts an empty box from the template. Amend, and a message already in the box, come first. */
  function startFromTemplate() {
    if (!template || amend || summary.trim() || body.trim()) return
    summary = template.summary
    body = template.body
    showBody ||= body !== ''
  }

  /** Reads the template, which can change between commits, and starts an empty box from it. */
  async function loadTemplate() {
    template = await CommitTemplate(path).catch(() => null)
    startFromTemplate()
  }
  void loadTemplate()

  let files = $derived(wt?.status.files ?? [])

  /**
   * Files whose changes, staged and not, are only formatting, read as code. Found after the
   * list loads, for a list short enough to read quickly.
   */
  let formatOnly = $state(new Set<string>())
  $effect(() => {
    const list = files
    const p = path
    formatOnly = new Set()
    if (!prefs.diffCode || !list.length || list.length > 25) return
    const inWorkTree = list.filter((f) => f.workTree === 'M' && !f.binary).map((f) => f.path)
    const inIndex = list.filter((f) => f.index === 'M' && !f.binary).map((f) => f.path)
    void Promise.all([inWorkTree.length ? FormattingOnly(p, 'unstaged', '', inWorkTree) : [], inIndex.length ? FormattingOnly(p, 'staged', '', inIndex) : []])
      .then(([w, i]) => {
        if (list !== files) return
        const ws = new Set(w)
        const is = new Set(i)
        // Every change the file has must be formatting.
        formatOnly = new Set(list.filter((f) => (ws.has(f.path) || is.has(f.path)) && (f.workTree !== 'M' || ws.has(f.path)) && (f.index !== 'M' || is.has(f.path))).map((f) => f.path))
      })
      .catch(() => {})
  })
  /** The files as the lists and their buttons take them, which the palette's commands go by
   * too (#1235). */
  let sets = $derived(changeSets(files))
  let conflicted = $derived(sets.conflicted)
  let unstaged = $derived(sets.unstaged)
  let staged = $derived(sets.staged)
  /** Commit was asked for before status had loaded: it runs once status says what's staged. */
  let commitWaiting = $state(false)
  /** There's a commit to amend: before the first, HEAD has none (#1228). */
  let canAmend = $derived(!!wt?.status.oid)
  /**
   * The last commit, read while Amend is ticked: whose it is, the files it already holds, and
   * the remote branches that have it (#1228). Read again when HEAD moves, and when the branch
   * moves against its upstream, as a push or a fetch does.
   */
  let last = $state<{ id: string; info: (app.CommitInfo & { files: NonNullable<app.CommitInfo['files']> }) | null; pushedTo: string[] } | null>(null)
  let lastKey = $derived(amend && wt?.status.oid ? [wt.status.oid, wt.status.upstream, wt.status.ahead, wt.status.behind].join(' ') : '')
  $effect(() => {
    const key = lastKey
    const p = path
    if (!key) {
      last = null
      return
    }
    const id = key.slice(0, key.indexOf(' '))
    // While another commit's details load, the old ones would be wrong, so they go. The same
    // commit's stay up meanwhile.
    if (untrack(() => last?.id) !== id) last = null
    let stale = false
    void Promise.all([CommitDetail(p, id).catch(() => null), PushedHead(p).catch(() => null)]).then(([info, pushedTo]) => {
      if (!stale) last = { id, info: info && { ...info, files: info.files ?? [] }, pushedTo: pushedTo ?? [] }
    })
    return () => {
      stale = true
    }
  })
  let pushedTo = $derived(last?.pushedTo ?? [])
  /** Which remote branches have the commit being amended, and what that means for pushing. */
  let pushedNote = $derived.by(() => {
    const [first, ...rest] = pushedTo
    if (!first) return ''
    const names = !rest.length ? first : rest.length === 1 ? `${first} and ${rest[0]}` : `${first} and ${rest.length} more`
    const where = !rest.length ? 'there' : rest.length === 1 ? 'to either' : 'to any of them'
    return `${names} already ${rest.length ? 'have' : 'has'} this commit. Amending makes a new one in its place, so pushing ${where} will need a force push.`
  })
  /**
   * While amending someone else's commit, its author: git keeps them, and only the committer
   * becomes you. The same address is the same person, or the same name when git has no address
   * for you.
   */
  let author = $derived.by(() => {
    const info = last?.info
    if (!info || !wt) return null
    const { name, email } = info.commit.author
    const me = wt.identity
    const mine = me.email ? email.toLowerCase() === me.email.toLowerCase() : name === me.name
    return mine ? null : { shown: info.author.name || name, full: `${name} <${email}>` }
  })
  let canCommit = $derived(summary.trim() !== '' && !unchanged && (amend ? canAmend : staged.length > 0) && conflicted.length === 0 && !busy)
  /** The checked-out branch, for saying where a commit will go. '' when there isn't one. */
  let headText = $derived(head ?? session.activeTab?.head ?? '')
  let detached = $derived(headText.startsWith('detached'))
  let branch = $derived(detached ? '' : headText)
  const plural = (n: number, what: string) => (n === 1 ? `1 ${what}` : `${n} ${what}s`)
  /** What to do next, in a word: each step of committing leads to the next. */
  let nextStep = $derived.by(() => {
    if (detached) return 'Make a branch first, so this work has somewhere to live.'
    if (conflicted.length) return `Fix ${conflicted.length === 1 ? 'this conflict' : `these ${conflicted.length} conflicts`}, and the commit can go ahead.`
    if (amend) return summary.trim() ? (pushedTo.length ? "Ready to amend a commit that's already pushed." : 'Ready to amend the last commit.') : 'Say what the amended commit does.'
    if (!staged.length) return 'Stage what belongs in this commit, then say what it does.'
    if (!summary.trim()) return `${plural(staged.length, 'file')} going in. Now say what the commit does.`
    if (unchanged) return `${plural(staged.length, 'file')} going in. Now fill in the template to say what the commit does.`
    return `${plural(staged.length, 'file')} going in, and ready to go.`
  })
  let commitLabel = $derived.by(() => {
    if (amend) return pushedTo.length ? 'Amend pushed commit' : 'Amend commit'
    if (commitWaiting) return 'Reading status…'
    if (!wt) return 'Commit'
    if (conflicted.length) return `Resolve ${plural(conflicted.length, 'conflict')} to commit`
    if (!staged.length) return 'Stage a file to commit it'
    if (!summary.trim()) return `Describe it to commit ${plural(staged.length, 'file')}`
    if (unchanged) return `Fill in the template to commit ${plural(staged.length, 'file')}`
    if (detached) return 'Commit anyway, without a branch'
    return `Commit ${plural(staged.length, 'file')}${branch ? ` to ${branch}` : ''}`
  })

  async function refresh() {
    if (showIgnored) void loadIgnored()
    const res = await session.run(() => repoReads(path).workingTree())
    const waiting = commitWaiting
    commitWaiting = false
    if (!res) return
    wt = res
    loaded()
    if (waiting) await commit()
  }

  let loaded = () => {}
  const firstRead = new Promise<void>((done) => (loaded = done))
  /** Resolves once the working tree has been read: a command from the palette waits for it
   * when it brings the panel up (#1235). */
  export function ready(): Promise<void> {
    return firstRead
  }

  // Refresh on open and whenever the backend reports a change on disk.
  $effect(() => {
    void session.revision[path]
    void refresh()
  })

  /** How much of a file is going in the commit. */
  type Tick = 'none' | 'part' | 'all'
  const isStaged = (f: git.FileStatus) => !f.untracked && !f.conflicted && f.index !== '.'
  const isUnstaged = (f: git.FileStatus) => !f.conflicted && (f.untracked || f.workTree !== '.')
  const tickOf = (f: git.FileStatus): Tick => (!isStaged(f) ? 'none' : isUnstaged(f) ? 'part' : 'all')

  let listed = $derived(sets.listed)
  // svelte-ignore state_referenced_locally
  let caseNoticeHidden = $state(caseNoticeSeen.has(path))
  let clashes = $derived(listed.filter((f) => f.caseClash))
  function hideCaseNotice() {
    caseNoticeSeen.add(path)
    caseNoticeHidden = true
  }
  // New names a case-sensitive filesystem holds but Windows and macOS can't. Real edits, so
  // they stay tickable.
  // svelte-ignore state_referenced_locally
  let twinNoticeHidden = $state(twinNoticeSeen.has(path))
  let twins = $derived(listed.filter((f) => f.caseTwin))
  function hideTwinNotice() {
    twinNoticeSeen.add(path)
    twinNoticeHidden = true
  }
  /** What Stage all and Discard all cover (see changeSets). */
  let stageable = $derived(sets.stageable)
  let discardable = $derived(sets.discardable)

  /** The two lists: what's going in the commit, and what isn't yet. A partly staged file is in
   * both. Each side is also a diff mode, which opens that side's changes. */
  type Side = 'staged' | 'unstaged'

  let fileQuery = $state('')
  let fileTree = $state(readTreeChoice())
  /** Folders closed in the tree, for each list apart. */
  let closed = $state({ staged: new Set<string>(), unstaged: new Set<string>(), ignored: new Set<string>(), last: new Set<string>() })
  let stagedRows = $derived(fileRows(staged, { query: fileQuery, tree: fileTree, closed: closed.staged }))
  let unstagedRows = $derived(fileRows(unstaged, { query: fileQuery, tree: fileTree, closed: closed.unstaged }))
  function toggleFolder(list: keyof typeof closed, p: string) {
    const was = closed[list]
    closed = { ...closed, [list]: new Set(was.has(p) ? [...was].filter((c) => c !== p) : [...was, p]) }
  }

  /** A row's height in pixels: a file, a folder of the tree, or a folder heading. Each row is
   * given its height from here, so what's drawn can't drift from what the window works out. */
  const rowHeight = (r: FileRow<unknown>) => (r.type === 'file' ? 30 : r.collapsible ? 28 : 24)
  // Only the rows in view are in the DOM, so tens of thousands of changed files stay quick.
  const stagedWindow = new ListWindow(() => stagedRows, rowHeight)
  const unstagedWindow = new ListWindow(() => unstagedRows, rowHeight)
  // The unstaged list is under the staged one, so it moves when that changes.
  $effect(() => {
    void stagedRows
    unstagedWindow.measure()
  })
  /** The last commit's files, above the others while amending, read-only (#1228). */
  let lastRows = $derived(fileRows(last?.info?.files ?? [], { query: fileQuery, tree: fileTree, closed: closed.last }))
  const lastWindow = new ListWindow(() => lastRows, rowHeight)
  // The two lists are under it, so they move when it changes.
  $effect(() => {
    void lastRows
    stagedWindow.measure()
    unstagedWindow.measure()
  })
  const rowsOf = (side: Side) => (side === 'staged' ? stagedRows : unstagedRows)
  const windowOf = (side: Side) => (side === 'staged' ? stagedWindow : unstagedWindow)

  // Moving between files while reading their diffs, within the list the open one is in.
  provideCommands(() => {
    const side = current?.mode
    if (side !== 'staged' && side !== 'unstaged') return []
    const step = (d: 1 | -1) => () => {
      const f = adjacentFile(rowsOf(side), current?.file, d)
      if (f) show(f, side)
    }
    return [
      { id: 'diff.nextFile', group: 'View', title: 'Next file', keywords: 'diff', shortcut: 'Alt+ArrowDown', run: step(1) },
      { id: 'diff.prevFile', group: 'View', title: 'Previous file', keywords: 'diff', shortcut: 'Alt+ArrowUp', run: step(-1) },
    ]
  })

  /** Space on a file row selects it, as it would on the checkbox, and Shift+Space a range;
   * Enter opens it. */
  function rowKey(e: KeyboardEvent, side: Side, p: string) {
    if (e.key !== ' ') return
    e.preventDefault()
    tickRow(side, p, e.shiftKey)
  }

  /** Opens a file's changes on one side, by default what's still unstaged if any is. */
  function show(f: git.FileStatus, side: Side = isUnstaged(f) ? 'unstaged' : 'staged') {
    openFile({ mode: side, file: f.path, oldPath: f.origPath })
  }

  // After the open diff stages, unstages or discards the last of a file's changes on its side,
  // it moves on to the file that took its place in that list, or the one before when it was the
  // last, and with none left goes back to the graph (#1231). The diff says so as soon as it has
  // reloaded; the lists, once git status answers, in case the diff's reload was overtaken.
  const sideOf = (t: DiffTarget | null | undefined): Side | null => (t?.mode === 'staged' || t?.mode === 'unstaged' ? t.mode : null)
  const listOf = (side: Side) => (side === 'staged' ? staged : unstaged)

  function moveOn(t: DiffTarget, side: Side, before: FileRow<git.FileStatus>[], now: git.FileStatus[]) {
    // Another file opened meanwhile, by the person or by the other of the two, stays.
    if (current !== t) return
    const next = moveOnFrom(before, t.file, now)
    if (next) show(next, side)
    else openFile(null)
  }

  /** The open diff wrote: the lists read that at once, rather than when the watcher says. */
  export async function diffWrote() {
    const t = current
    const side = sideOf(t)
    const before = side ? rowsOf(side) : []
    await refresh()
    if (!t || !side || listOf(side).some((f) => f.path === t.file)) return
    moveOn(t, side, before, listOf(side))
  }

  /** The open diff has nothing left of its file on its side. */
  export function diffSpent() {
    const t = current
    const side = sideOf(t)
    if (!t || !side) return
    moveOn(t, side, rowsOf(side), listOf(side).filter((f) => f.path !== t.file))
  }

  const isOpen = (f: git.FileStatus, side: Side) => current?.file === f.path && current.mode === side

  // Selecting files in either list, to stage, unstage or stash them together. A partly staged
  // file is selected in each list apart.
  let selected = $state(new Set<string>())
  const selKey = (side: Side, p: string) => `${side}:${p}`
  /** What's selected, by list, leaving out files no longer there. */
  let selection = $derived.by(() => {
    const there = { staged: new Set(staged.map((f) => f.path)), unstaged: new Set(unstaged.map((f) => f.path)) }
    const out: Record<Side, string[]> = { staged: [], unstaged: [] }
    for (const k of selected) {
      const at = k.indexOf(':')
      const side = k.slice(0, at) as Side
      const p = k.slice(at + 1)
      if (there[side]?.has(p)) out[side].push(p)
    }
    return out
  })
  let selectedPaths = $derived([...new Set([...selection.staged, ...selection.unstaged])])
  /** The row last ticked or unticked, which a range with Shift starts from. */
  let anchor: { side: Side; path: string } | null = null

  /**
   * Ticks or unticks a file's row. With Shift, every file shown from the row last ticked or
   * unticked in the same list to this one goes the same way, in the order they're shown, so a
   * filter or a closed folder leaves its files out (#1232).
   */
  function tickRow(side: Side, p: string, range = false) {
    const on = !selected.has(selKey(side, p))
    let span = [p]
    if (range && anchor?.side === side) {
      const shown = rowsOf(side).flatMap((r) => (r.type === 'file' ? [r.file.path] : []))
      const [from, to] = [shown.indexOf(anchor.path), shown.indexOf(p)]
      if (from >= 0 && to >= 0) span = shown.slice(Math.min(from, to), Math.max(from, to) + 1)
    }
    const keys = new Set(span.map((s) => selKey(side, s)))
    selected = new Set(on ? [...selected, ...keys] : [...selected].filter((k) => !keys.has(k)))
    anchor = { side, path: p }
    if (confirmDiscard?.at === 'selection') confirmDiscard = null
  }
  function clearSelection() {
    selected = new Set()
    anchor = null
    if (confirmDiscard?.at === 'selection') confirmDiscard = null
  }

  // A range can select thousands of files, so they're looked up by path.
  let unstagedByPath = $derived(new Map(unstaged.map((f) => [f.path, f])))

  async function stageSelected() {
    const paths = selection.unstaged.filter((p) => {
      const f = unstagedByPath.get(p)
      return !f || canStage(f)
    })
    clearSelection()
    if (paths.length) await stage(paths)
  }

  /** The selected files Discard takes: a submodule's changes are its own to throw away (#1222). */
  let discardSelection = $derived(selection.unstaged.filter((p) => !unstagedByPath.get(p)?.submodule))

  /** What Discard asks about the selection: a file git doesn't track yet goes for good. */
  let discardQuestion = $derived.by(() => {
    const fresh = discardSelection.filter((p) => unstagedByPath.get(p)?.untracked).length
    const changed = discardSelection.length - fresh
    if (!changed) return `Delete ${count(fresh, 'untracked file')}?`
    return `Discard changes to ${count(changed, 'file')}${fresh ? ` and delete ${fresh} untracked` : ''}?`
  })

  async function discardSelected() {
    const paths = discardSelection
    clearSelection()
    if (paths.length) await discard(paths)
  }

  async function unstageSelected() {
    const paths = selection.staged
    clearSelection()
    if (paths.length) await unstage(paths)
  }

  // The buttons' own actions, which the palette's commands run through RepoView (#1235). A
  // key can run one while its button is disabled, so each checks for itself: with nothing
  // stageable, Stage all's empty list would mean everything, conflicted files included.
  export function stageAll() {
    if (!stageable.length || busy) return
    void stage(stageable.length === unstaged.length && !conflicted.length ? [] : stageable.map((f) => f.path))
  }

  export function unstageAll() {
    if (staged.length && !busy) void unstage([])
  }

  /** Asks about Discard all over the unstaged list, with the focus on No. */
  export async function askDiscardAll() {
    if (!discardable.length || busy) return
    stashing = false
    confirmDiscard = { at: 'all', paths: discardable.map((f) => f.path) }
    await tick()
    keepAll?.focus()
  }

  /** Opens the stash sheet, as Stash… does, with the cursor in its message. */
  export async function startStash() {
    if (!stashable.length || busy) return
    if (!stashing) openStash()
    await tick()
    stashBox?.focus()
  }

  /** Ticks Amend, which brings the last commit's message, and puts the cursor in the summary. */
  export async function startAmend() {
    if (!canAmend || busy) return
    if (!amend) {
      amend = true
      await toggleAmend()
    }
    await tick()
    summaryBox?.focus()
  }

  export const amending = () => amend

  let keepAll = $state<HTMLButtonElement>()
  let stashBox = $state<HTMLInputElement>()
  let summaryBox = $state<HTMLInputElement>()

  // Stashing some files. The sheet starts with the selected files ticked, or all of them.
  function openStash(paths?: string[]) {
    if (stashing && !paths) {
      stashing = false
      return
    }
    stashPick = new Set(paths ?? (selectedPaths.length ? selectedPaths : stashable.map((f) => f.path)))
    stashing = true
  }

  /** The files a stash can take (see changeSets). */
  let stashable = $derived(sets.stashable)
  let stashFiles = $derived(stashable.filter((f) => stashPick.has(f.path)))
  let stashRows = $derived(fileRows(stashable))
  const stashWindow = new ListWindow(() => stashRows, rowHeight)

  function togglePick(p: string) {
    stashPick = new Set(stashPick.has(p) ? [...stashPick].filter((s) => s !== p) : [...stashPick, p])
  }

  function pickAll() {
    stashPick = stashFiles.length === stashable.length ? new Set() : new Set(stashable.map((f) => f.path))
  }

  /** What a file brings into the stash. */
  const stashPart = (f: git.FileStatus) => (f.untracked ? 'new' : tickOf(f) === 'part' ? 'staged + unstaged' : tickOf(f) === 'all' ? 'staged' : 'unstaged')

  /** Notes on what the ticked files mean for the stash. */
  let stashNotes = $derived.by(() => {
    const notes: string[] = []
    const fresh = stashFiles.filter((f) => f.untracked)
    const part = stashFiles.filter((f) => tickOf(f) === 'part')
    if (fresh.length === 1) notes.push(`${fileName(fresh[0].path)} is new to git, so it goes in too. It comes back as a new file.`)
    else if (fresh.length) notes.push(`${fresh.length} files are new to git, so they go in too. They come back as new files.`)
    if (part.length === 1) notes.push(`${fileName(part[0].path)} is partly staged. Both parts go in, and come back unstaged.`)
    else if (part.length) notes.push(`${part.length} files are partly staged. Both parts go in, and come back unstaged.`)
    const subs = listed.filter((f) => f.submodule)
    if (subs.length === 1) notes.push(`${fileName(subs[0].path)} is a submodule, so it stays as it is: a stash can't set aside what changed in it.`)
    else if (subs.length) notes.push(`${subs.length} submodules stay as they are: a stash can't set aside what changed in them.`)
    return notes
  })

  async function saveStash() {
    const picked = stashFiles
    if (!picked.length) return
    // Everything: a plain stash, as before there was a choice.
    const every = picked.length === listed.length && !conflicted.length
    busy = true
    const id = await session.run(() =>
      StashSave(
        path,
        stashMessage,
        picked.some((f) => f.untracked),
        every ? [] : picked.map((f) => f.path),
      ),
    )
    busy = false
    if (id) {
      stashing = false
      stashMessage = ''
      clearSelection()
      if (!ofCommits(current?.mode) && picked.some((f) => f.path === current?.file)) openFile(null)
      const left = listed.length - picked.length
      toasts.show(`Stashed ${plural(picked.length, 'file')}.${left ? ` ${left === 1 ? 'The other one is' : `The other ${left} are`} still here.` : ''}`, {
        label: 'Undo',
        run: async () => {
          await session.run(() => StashAction(path, id, 'pop'))
          await refresh()
        },
      })
    }
    await refresh()
  }

  async function act(fn: () => Promise<void>) {
    busy = true
    await session.run(fn)
    busy = false
    await refresh()
  }

  // Rows that just moved between the lists land with a rose wash that fades, so the eye
  // follows them (the row-land keyframes in style.css).
  let landed = $state<Set<string> | null>(null)
  let landedTimer: ReturnType<typeof setTimeout> | undefined

  function land(side: Side, paths: string[]) {
    clearTimeout(landedTimer)
    landed = new Set(paths.map((p) => selKey(side, p)))
    landedTimer = setTimeout(() => (landed = null), 1000)
  }

  async function stage(paths: string[]) {
    const moving = paths.length ? paths : unstaged.map((f) => f.path)
    await act(() => StageFiles(path, paths))
    land('staged', moving)
  }

  async function unstage(paths: string[]) {
    const moving = paths.length ? paths : staged.map((f) => f.path)
    await act(() => UnstageFiles(path, paths))
    land('unstaged', moving)
  }

  async function discard(paths: string[]) {
    confirmDiscard = null
    if (current && paths.includes(current.file)) openFile(null)
    busy = true
    // What it throws away is kept for Undo (#1234): its step's label comes back.
    const label = await session.run(() => DiscardFiles(path, paths))
    busy = false
    await refresh()
    showDiscarded(path, label)
  }

  // Ignoring files. Quick picks write a rule straight away; anything that needs a choice,
  // such as tracked files the rule would match, goes through the Ignore dialog.
  let ignoring = $state<{ subject: IgnoreSubject; initial?: { pattern: string; scope: IgnoreScope } } | null>(null)
  let globalFile = ''
  // svelte-ignore state_referenced_locally
  void IgnoreFileNames(path)
    .then((n) => (globalFile = n.global))
    .catch(() => {})
  const where = (source: string) => sourceName(source, globalFile)

  function announceIgnore(added: app.IgnoreAdded) {
    const bits = [`${added.rule.pattern} added to ${where(added.rule.source)}.`]
    if (added.hidden) bits.push(`${count(added.hidden, 'file')} hidden.`)
    const untracked = added.untracked ?? []
    if (untracked.length) bits.push(`${count(untracked.length, 'file')} no longer tracked.`)
    toasts.show(bits.join(' '), {
      label: 'Undo',
      run: async () => {
        await session.run(() => UndoIgnore(path, added))
        await refresh()
      },
    })
    if (current && untracked.includes(current.file)) openFile(null)
  }

  async function quickIgnore(subject: IgnoreSubject, scope: IgnoreScope, pattern: string, untrack: string[]) {
    const target: IgnoreTarget = { scope }
    busy = true
    const pv = await session.run(() => PreviewIgnore(path, target, pattern))
    busy = false
    if (!pv) return
    // Other tracked files match: whether to stop tracking them is the person's call.
    if ((pv.tracked ?? []).some((p) => !untrack.includes(p))) {
      ignoring = { subject, initial: { pattern, scope } }
      return
    }
    busy = true
    const added = await session.run(() => AddIgnore(path, target, pattern, untrack))
    busy = false
    if (added) announceIgnore(added)
    await refresh()
  }

  function ignoreItems(f: git.FileStatus): MenuItem[] {
    const name = fileName(f.path)
    const subject: IgnoreSubject = { kind: 'file', path: f.path }
    const more: MenuItem = { label: 'Ignore…', separator: true, run: () => void (ignoring = { subject }) }
    const rules: MenuItem = { label: 'Edit ignore rules…', run: () => ignoreRules.show(path) }
    if (!f.untracked) return [{ label: `Ignore ${name} and stop tracking it`, run: () => quickIgnore(subject, 'root', anchored(f.path), [f.path]) }, more, rules]
    const ext = extension(f.path)
    return [
      { label: `Ignore ${name}`, run: () => quickIgnore(subject, 'root', anchored(f.path), []) },
      ...(ext ? [{ label: `Ignore every .${ext} file`, run: () => quickIgnore(subject, 'root', `*.${escapeName(ext)}`, []) }] : []),
      { label: `Ignore ${name} only on this machine`, separator: true, run: () => quickIgnore(subject, 'exclude', anchored(f.path), []) },
      more,
      rules,
    ]
  }

  async function copyPath(p: string) {
    if (!(await copyText(p).catch(() => false))) toasts.show("Couldn't copy to the clipboard.")
  }

  function fileMenu(e: MouseEvent, f: git.FileStatus) {
    if (!onMenu) return
    e.preventDefault()
    const name = fileName(f.path)
    // In the diff tool (#939): a new file has nothing to compare it with yet, and a file
    // with changes both staged and not says which it opens.
    const tool = diffTools.of(path)?.name ?? ''
    const unstaged = isUnstaged(f) && !f.untracked && !f.conflicted
    const staged = isStaged(f) && !f.conflicted
    const both = unstaged && staged
    // A submodule is a repository of its own (#1222): its commit can be staged when it moved,
    // and the rest is done in its own tab. Ignoring it would untrack it with git rm --cached,
    // which leaves .gitmodules naming a submodule that isn't there.
    const sub = f.submodule
    // Not in the working tree: deleted there, or deleted and staged.
    const gone = f.workTree === 'D' || (f.index === 'D' && f.workTree === '.')
    const items: MenuItem[] = [
      ...(sub ? [{ label: `Open ${name} as a tab`, icon: 'folder-open' as const, run: () => openSubmodule(path, f.path) }] : []),
      ...(isUnstaged(f) && canStage(f) ? [{ label: `Stage ${name}`, icon: 'plus' as const, run: () => stage([f.path]) }] : []),
      ...(isStaged(f) ? [{ label: `Unstage ${name}`, icon: 'minus' as const, run: () => unstage([f.path]) }] : []),
      ...(f.conflicted || sub ? [] : [{ label: `Stash ${name}…`, icon: 'stash' as const, run: () => openStash([f.path]) }]),
      ...(unstaged && !sub ? diffToolItems(path, { mode: 'unstaged', file: f.path }, both ? `Open the unstaged changes in ${tool}` : undefined) : []),
      ...(staged && !sub ? diffToolItems(path, { mode: 'staged', file: f.path, oldPath: f.origPath }, both ? `Open the staged changes in ${tool}` : undefined) : []),
      // In other apps (#1236): a file that's gone shows the folder it was in.
      ...fileItems(path, f.path, { editor: !sub && !gone, separator: true }),
      focusPathItem(path, f.path),
      { label: 'Copy path', icon: 'copy', run: () => copyPath(f.path) },
      ...(sub ? [] : [{ label: 'Ignore', icon: 'eye' as const, separator: true, items: ignoreItems(f) }]),
      ...(isUnstaged(f) && !sub ? [{ label: f.untracked ? `Delete ${name}…` : `Discard changes to ${name}…`, icon: 'undo' as const, separator: true, run: () => void (confirmDiscard = { at: 'file', paths: [f.path] }) }] : []),
    ]
    onMenu(items, e.clientX, e.clientY)
  }

  function folderMenu(e: MouseEvent, dir: string) {
    if (!onMenu || !dir) return
    e.preventDefault()
    const name = `${fileName(dir)}/`
    const subject: IgnoreSubject = { kind: 'folder', path: dir }
    const pattern = `${anchored(dir)}/`
    onMenu(
      [
        { label: `Ignore the folder ${name}`, icon: 'eye', run: () => quickIgnore(subject, 'root', pattern, []) },
        { label: `Ignore ${name} only on this machine`, run: () => quickIgnore(subject, 'exclude', pattern, []) },
        { label: 'Ignore…', separator: true, run: () => void (ignoring = { subject }) },
        { label: 'Edit ignore rules…', run: () => ignoreRules.show(path) },
        { ...focusPathItem(path, `${dir}/`), separator: true },
        { label: 'Copy path', icon: 'copy', run: () => copyPath(dir) },
        showItem(path, dir),
      ],
      e.clientX,
      e.clientY,
    )
  }

  // Ignored files, listed on request. The choice is remembered per repository.
  // svelte-ignore state_referenced_locally
  const SHOW_IGNORED_KEY = `gitrevenge.showIgnored:${path}`
  let showIgnored = $state(readShowIgnored())
  let ignoredList = $state<(app.Ignored & { files: NonNullable<app.Ignored['files']> }) | null>(null)

  function readShowIgnored(): boolean {
    try {
      return localStorage.getItem(SHOW_IGNORED_KEY) === 'on'
    } catch {
      return false
    }
  }

  function toggleIgnored() {
    showIgnored = !showIgnored
    try {
      if (showIgnored) localStorage.setItem(SHOW_IGNORED_KEY, 'on')
      else localStorage.removeItem(SHOW_IGNORED_KEY)
    } catch {
      // Only a convenience; the list still opens.
    }
    if (showIgnored) void loadIgnored()
  }

  let ignoredAsked = 0
  async function loadIgnored() {
    const n = ++ignoredAsked
    const res = await IgnoredFiles(path).catch(() => null)
    if (n === ignoredAsked) ignoredList = res && { ...res, files: res.files ?? [] }
  }

  /** Ignored paths as list rows: a whole folder keeps its trailing slash in its name. */
  let ignoredRows = $derived(
    fileRows(
      (ignoredList?.files ?? []).map((item) => ({ path: item.path.replace(/\/$/, ''), item })),
      { query: fileQuery, tree: fileTree, closed: closed.ignored },
    ),
  )
  // An ignored file has no status glyph, and its row is a pixel shorter for it.
  const ignoredHeight = (r: FileRow<unknown>) => (r.type === 'file' ? 29 : rowHeight(r))
  const ignoredWindow = new ListWindow(() => ignoredRows, ignoredHeight)
  // The ignored list is under the files, so it moves when they change.
  $effect(() => {
    void lastRows
    void stagedRows
    void unstagedRows
    ignoredWindow.measure()
  })
  const sameRule = (a: git.IgnoreLine, b: git.IgnoreLine) => a.source === b.source && a.line === b.line

  async function stopIgnoring(item: git.IgnoredFile, except: boolean) {
    busy = true
    const rule = await session.run(() => StopIgnoring(path, item.path, item.rule, except))
    busy = false
    if (!rule) return
    const src = where(rule.source)
    toasts.show(except ? `${rule.pattern} added to ${src}.` : `${rule.pattern} removed from ${src}.`, {
      label: 'Undo',
      run: async () => {
        await session.run(() => (except ? RemoveIgnoreRule(path, rule) : RestoreIgnoreRule(path, rule)))
        await refresh()
      },
    })
    await refresh()
  }

  function ignoredMenu(e: MouseEvent, item: git.IgnoredFile) {
    if (!onMenu) return
    e.preventDefault()
    const name = item.path.endsWith('/') ? `${fileName(item.path.slice(0, -1))}/` : fileName(item.path)
    const others = (ignoredList?.files ?? []).filter((o) => o !== item && sameRule(o.rule, item.rule)).length
    const global = where(item.rule.source) === 'your global excludes file'
    const back = others ? `, which also brings back ${count(others, 'more path')}${ignoredList?.truncated ? ' or more' : ''}` : ''
    onMenu(
      [
        {
          label: 'Stop ignoring',
          icon: 'eye',
          items: [
            { label: `Ignored by ${item.rule.pattern}, line ${item.rule.line} of ${where(item.rule.source)}`, icon: 'info', disabled: true },
            ...(item.canExcept
              ? [{ label: `Make an exception for ${name}`, separator: true, run: () => stopIgnoring(item, true) }]
              : [{ label: `No exception can reach inside an ignored folder`, separator: true, disabled: true }]),
            { label: `Remove the rule ${item.rule.pattern}${global ? ' from every repository' : ''}${back}`, danger: global, run: () => stopIgnoring(item, false) },
            { label: `Open ${where(item.rule.source)} at line ${item.rule.line}`, separator: true, run: () => ignoreRules.show(path, item.rule.source, item.rule.line) },
          ],
        },
        { label: 'Copy path', icon: 'copy', separator: true, run: () => copyPath(item.path) },
      ],
      e.clientX,
      e.clientY,
    )
  }

  async function toggleAmend() {
    if (amend) {
      stash = { summary, body }
      const msg = (await session.run(() => LastCommitMessage(path))) ?? ''
      const nl = msg.indexOf('\n')
      summary = nl < 0 ? msg : msg.slice(0, nl)
      body = nl < 0 ? '' : msg.slice(nl + 1).trim()
    } else {
      if (stash) ({ summary, body } = stash)
      stash = null
      // Set aside before the template had been read, the box may be empty.
      startFromTemplate()
    }
  }

  let bodyBox = $state<HTMLTextAreaElement>()

  /** Adds a trailer to the description, and puts the cursor at the end of it to carry on. */
  async function addTrailer(key: string, value = '') {
    body = appendTrailer(body, key, value)
    showBody = true
    await tick()
    bodyBox?.focus()
    bodyBox?.setSelectionRange(body.length, body.length)
  }

  async function trailerMenu(e: MouseEvent) {
    const { clientX: x, clientY: y } = e
    // Only suggestions: without them, the common keys are still there.
    const hints = await TrailerHints(path).catch(() => null)
    const keys: MenuItem[] = trailerKeyChoices(hints?.keys ?? []).map((k) => {
      const me = wt?.identity.name && wt.identity.email ? `${wt.identity.name} <${wt.identity.email}>` : ''
      return { label: `${k}:`, run: () => void addTrailer(k, k.toLowerCase() === 'signed-off-by' ? me : '') }
    })
    const people: MenuItem[] = (hints?.people ?? []).map((p, i) => ({
      label: `Co-authored-by: ${asPerson(p)?.name ?? p}`,
      separator: i === 0,
      run: () => void addTrailer('Co-authored-by', p),
    }))
    onMenu?.([...keys, ...people], x, y)
  }

  interface Committed {
    id: string
    summary: string
    body: string
    /** It amended the last commit: undone, the box ticks Amend again, to make it again. */
    amend: boolean
    /** The undo's label, for asking first when the commit is already pushed. */
    undo: string
  }

  /** The commit made last here, while it's the next step for undo or for redo (#1230). */
  let justCommitted = $state<Committed | null>(null)
  /** Undoing it is the next undo: the strip offers that. */
  let undoNext = $state(false)
  /** Undoing it put its message back in the box, for a redo to take out again. */
  let givenBack = false
  /** Counts reads of the undo history, so an answer a newer read overtook is dropped. */
  let historyReads = 0

  // Undo and redo can come from anywhere: the strip, the toolbar, Ctrl+Z, the palette. Each
  // changes the undo history, which the session counts.
  $effect(() => {
    void session.undoRevision[path]
    untrack(() => void followHistory())
  })

  /**
   * Keeps the strip and the box in step with the undo history: the strip goes when undoing the
   * commit is no longer next, undoing it puts its message back, and redoing it takes that out.
   */
  async function followHistory() {
    if (!justCommitted) return
    const read = ++historyReads
    const state = await UndoState(path).catch(() => null)
    const c = justCommitted
    if (read !== historyReads || !state || !c) return
    if (state.undoCommit === c.id) {
      // Next again, as after a redo: the message goes with the commit, if it's as the undo left it.
      if (givenBack && summary === c.summary && body === c.body && amend === c.amend) {
        summary = ''
        body = ''
        showBody = false
        amend = false
        startFromTemplate()
      }
      givenBack = false
      undoNext = true
    } else if (state.redoCommit === c.id) {
      undoNext = false
      givenBack ||= giveBack(c)
    } else {
      // Something else was done since: the commit is no longer the next step either way.
      justCommitted = null
      undoNext = false
      givenBack = false
    }
  }

  /** Puts an undone commit's message back in the box. A message started since stays: it's newer.
   * The template as it started the box isn't one. */
  function giveBack(c: Committed): boolean {
    if (amend || ((summary.trim() || body.trim()) && !unchanged)) return false
    summary = c.summary
    body = c.body
    showBody ||= c.body !== ''
    amend = c.amend
    return true
  }

  async function undoCommit() {
    const c = justCommitted
    if (!c || busy) return
    busy = true
    // Something else may have happened since; undo must not take that back instead.
    const state = await session.run(() => UndoState(path))
    const next = state?.undoCommit === c.id
    // Pushed since committing: this would leave the remote behind, so it asks first.
    const shared = next ? await PushedUndo(path, true).catch(() => null) : null
    busy = false
    if (!next) await followHistory()
    else if (shared?.total) pushedUndo = { done: c, shared }
    else await takeBack()
  }

  let pushedUndo = $state<{ done: Committed; shared: app.SharedCommits } | null>(null)

  async function takeBack() {
    busy = true
    await session.run(() => Undo(path))
    busy = false
    await followHistory()
    await refresh()
  }

  async function commit() {
    if (!wt && !amend && summary.trim()) {
      commitWaiting = true
      return
    }
    if (!canCommit) return
    busy = true
    const message = body.trim() ? `${summary.trim()}\n\n${body.trim()}` : summary.trim()
    const committed = { summary: summary.trim(), body: body.trim(), amend }
    const id = await session.run(() => CommitChanges(path, message, amend))
    busy = false
    if (id) {
      const state = await session.run(() => UndoState(path))
      // A read of the history still under way may have begun before this commit: this replaces it.
      historyReads++
      justCommitted = state?.undoCommit === id ? { id, ...committed, undo: state.undo } : null
      undoNext = !!justCommitted
      givenBack = false
      showBody = false
      summary = ''
      body = ''
      amend = false
      stash = null
      drafts.delete(path)
      // The next commit starts from the template again, as git's editor does each time.
      void loadTemplate()
      if (!ofCommits(current?.mode)) openFile(null)
      onCommitted?.(id)
    }
    await refresh()
  }

  /** Commits, as the button does. With something to commit and nothing said about it yet, nor
   * anything past the commit template, the cursor goes where that's said. */
  export function commitNow() {
    if (!wt || canCommit) return void commit()
    if ((!summary.trim() || unchanged) && !conflicted.length && (amend ? canAmend : staged.length > 0)) summaryBox?.focus()
  }

  /** Commit's keys, which can be changed (#1235). Outside the panel the command answers them;
   * in here, and in the boxes where the command stands aside for typing, the panel does. */
  let commitKeys = $derived(commands.keyFor(COMMIT_COMMAND, COMMIT_KEYS))

  function onKey(e: KeyboardEvent) {
    const keys = commitKeys
    // The default takes Ctrl or ⌘ on any system, as it always has.
    const hit = keys === COMMIT_KEYS ? (e.ctrlKey || e.metaKey) && e.key === 'Enter' : !!keys && matchesShortcut(e, keys, isMac)
    if (!hit) return
    // In a box, keys that type something go on typing it.
    const k = parseShortcut(keys)
    if (isTyping(e.target) && !k.mod && !k.alt && !/^F\d+$/.test(k.key)) return
    // The stash sheet is a form of its own, not the commit's.
    if ((e.target as Element | null)?.closest?.('.sheet')) return
    e.preventDefault()
    commitNow()
  }

  interface StatusGlyph {
    icon: IconName
    label: string
    /** Picks the colour; the icon's shape carries the meaning on its own. */
    kind: 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked' | 'conflict'
  }

  const STATUS: Record<string, StatusGlyph> = {
    A: { icon: 'st-added', label: 'Added', kind: 'added' },
    M: { icon: 'st-modified', label: 'Modified', kind: 'modified' },
    T: { icon: 'st-modified', label: 'Type changed', kind: 'modified' },
    D: { icon: 'st-deleted', label: 'Deleted', kind: 'deleted' },
    R: { icon: 'st-renamed', label: 'Renamed', kind: 'renamed' },
    C: { icon: 'st-renamed', label: 'Copied', kind: 'renamed' },
    '?': { icon: 'st-untracked', label: 'Untracked', kind: 'untracked' },
    '!': { icon: 'st-conflict', label: 'Conflicted', kind: 'conflict' },
  }

  function status(f: git.FileStatus, inStaged: boolean): StatusGlyph {
    const code = f.untracked ? '?' : f.conflicted ? '!' : inStaged ? f.index : f.workTree
    return STATUS[code] ?? STATUS.M
  }
</script>

{#snippet fileRow(r: Extract<FileRow<git.FileStatus>, { type: 'file' }>, index: number, side: Side)}
  {const f = $derived(r.file)}
  {const st = $derived(status(f, side === 'staged'))}
  {const lines = $derived((side === 'staged' ? f.stagedLines : f.unstagedLines) ?? f)}
  {const key = $derived(selKey(side, f.path))}
  <li class={[isOpen(f, side) && 'active', selected.has(key) && 'picked', landed?.has(key) && 'landed']} data-row={index} aria-posinset={index + 1} aria-setsize={rowsOf(side).length} style:--depth={r.depth} style:top="{windowOf(side).tops[index]}px" style:height="{rowHeight(r)}px">
    <!-- A click from the keyboard, Shift+Space on the checkbox, carries Shift too. -->
    <input type="checkbox" class="tick" aria-label="Select {f.path}, {side}" checked={selected.has(key)} onclick={(e) => tickRow(side, f.path, e.shiftKey)} />
    <button class="name" data-file-row onkeydown={(e) => rowKey(e, side, f.path)} onclick={() => show(f, side)} oncontextmenu={(e) => fileMenu(e, f)} title={f.origPath ? `${f.origPath} → ${f.path}` : f.path}>
      <span class="code s-{st.kind}" title={st.label}><Icon name={st.icon} size={14} /><span class="visually-hidden">{st.label}</span></span>
      <span class={['path', f.submodule && 'whole']}>{fileName(f.path)}</span>
      {#if f.origPath}<span class="from">from {f.origPath}</span>{/if}
      {#if tickOf(f) === 'part'}<span class="partly" title={side === 'staged' ? 'The rest of its changes are unstaged' : 'The rest of its changes are staged'}>{side === 'staged' ? 'part · rest below' : 'part · rest above'}</span>{/if}
      {#if formatOnly.has(f.path)}<span class="fmt-only" title="Only how the code is written changed">formatting only</span>{/if}
      {#if f.caseClash}<span class="partly" title="Another file has the same name in different letter case">case clash</span>{/if}
      {#if f.caseTwin}<span class="partly" title="Another file has the same name in different letter case. Windows and macOS can keep only one.">case twin</span>{/if}
      {#if f.submodule}<span class="partly sub-note" title={submoduleTitle(f, side === 'staged')}>{submoduleNote(f, side === 'staged')}</span>{/if}
      {#if lines.binary}
        <span class="binary">binary</span>
      {:else if lines.added || lines.deleted}
        <span class="added">+{lines.added}</span>
        <span class="deleted">−{lines.deleted}</span>
      {/if}
    </button>
    {#if side === 'unstaged' && confirmDiscard?.at === 'file' && confirmDiscard.paths[0] === f.path}
      <span class="confirm">
        Discard?
        <button class="btn sm danger" onclick={() => discard([f.path])}>Yes</button>
        <button class="btn sm secondary" onclick={() => (confirmDiscard = null)}>No</button>
      </span>
    {:else}
      {#if side === 'unstaged' && !f.submodule}
        <button class="btn sm quiet icon row-act danger-act" disabled={busy} onclick={() => (confirmDiscard = { at: 'file', paths: [f.path] })} title={f.untracked ? 'Delete the file' : 'Discard changes'} aria-label="{f.untracked ? 'Delete' : 'Discard changes to'} {f.path}"><Icon name="undo" size={14} /></button>
      {/if}
      {#if !f.submodule}
        <button class="btn sm quiet icon row-act" disabled={busy} onclick={() => openStash([f.path])} title="Stash this file" aria-label="Stash {f.path}"><Icon name="stash" size={14} /></button>
      {/if}
      {#if side === 'staged'}
        <button class="btn sm quiet icon row-act" disabled={busy} onclick={() => unstage([f.path])} title="Unstage" aria-label="Unstage {f.path}"><Icon name="down" size={14} /></button>
      {:else if canStage(f)}
        <button class="btn sm quiet icon row-act" disabled={busy} onclick={() => stage([f.path])} title="Stage" aria-label="Stage {f.path}"><Icon name="up" size={14} /></button>
      {:else}
        <button class="btn sm quiet icon row-act" onclick={() => openSubmodule(path, f.path)} title="Open it as a tab, to commit what changed inside it" aria-label="Open {f.path} as a tab"><Icon name="folder-open" size={14} /></button>
      {/if}
    {/if}
  </li>
{/snippet}

{#snippet folderRow(r: Extract<FileRow<git.FileStatus>, { type: 'folder' }>, index: number, side: Side)}
  <li class="folder-row" data-row={index} aria-posinset={index + 1} aria-setsize={rowsOf(side).length} style:--depth={r.depth} style:top="{windowOf(side).tops[index]}px" style:height="{rowHeight(r)}px">
    {#if r.collapsible}
      <button class="folder" aria-expanded={r.open} title={r.path} onclick={() => toggleFolder(side, r.path)} oncontextmenu={(e) => folderMenu(e, r.path)}><Icon name="chevron" size={12} />{r.name}/</button>
    {:else}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="folder" title={r.path} oncontextmenu={(e) => folderMenu(e, r.path)}>{r.name}</div>
    {/if}
  </li>
{/snippet}

{#snippet fileList(side: Side)}
  {const list = $derived(rowsOf(side))}
  {const win = $derived(windowOf(side))}
  <ul class="windowed" {@attach win.follow} style:height="{win.height}px">
    {#each win.drawn as index (list[index].key)}
      {const r = $derived(list[index])}
      {#if r.type === 'folder'}
        {@render folderRow(r, index, side)}
      {:else}
        {@render fileRow(r, index, side)}
      {/if}
    {/each}
  </ul>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside class="panel" onkeydown={onKey} role="region" aria-label="Uncommitted changes">
  <div class="top">
    <div class="title">
      <span class="hand">{detached ? headText : branch ? `on ${branch}` : 'still on your desk'}</span>
      <h2>{wt && files.length ? `${plural(files.length, 'file')} changed` : 'Uncommitted changes'}</h2>
      {#if wt && files.length}<p class="next">{nextStep}</p>{/if}
    </div>
    <button class={['btn quiet', showIgnored && 'pressed']} aria-pressed={showIgnored} onclick={toggleIgnored} title={showIgnored ? 'Hide ignored files' : 'Show ignored files'}><Icon name="eye" />Ignored</button>
    <button class={['btn quiet', stashing && 'pressed']} aria-pressed={stashing} disabled={busy || stashable.length === 0} onclick={() => openStash()} title="Set changes aside in a stash"
      ><Icon name="stash" />{selectedPaths.length && !stashing ? `Stash ${selectedPaths.length}…` : 'Stash…'}</button
    >
  </div>
  {#if detached && files.length}
    <div class="notice detached" role="note">
      <strong>You're not on a branch.</strong>
      You're {headText}. A commit made here is easy to lose once you switch away.
      {#if onNewBranch}<button class="btn sm" onclick={onNewBranch}>Create a branch here</button>{/if}
    </div>
  {/if}
  {#if clashes.length && !caseNoticeHidden}
    <div class="notice" role="note">
      <strong>{clashes.length === 1 ? 'This may not be your edit.' : `These ${clashes.length} may not be your edits.`}</strong>
      {clashes.length === 1 ? 'Its name differs' : 'Each name differs'} from another file's only by letter case, which this computer can't keep apart, so git sees a change you never made.
      <button class="btn sm secondary" onclick={hideCaseNotice}>{clashes.length === 1 ? 'Leave it out' : `Leave these ${clashes.length} out`}</button>
    </div>
  {/if}
  {#if twins.length && !twinNoticeHidden}
    <div class="notice" role="note">
      <strong>{twins.length === 1 ? 'This name will clash on Windows and macOS.' : `These ${twins.length} names will clash on Windows and macOS.`}</strong>
      {twins.length === 1 ? 'It differs' : 'Each differs'} from another file's only by letter case. Those systems can hold only one of them, so a checkout there shows changes nobody made.
      <button class="btn sm secondary" onclick={hideTwinNotice}>Got it</button>
    </div>
  {/if}
  {#if stashing}
    <form
      class="sheet"
      aria-label="Stash files"
      onsubmit={(e) => {
        e.preventDefault()
        void saveStash()
      }}
    >
      <div class="sheet-head">
        <span class="hand">set aside</span>
        <h3>Stash {plural(stashFiles.length, 'file')}{stashable.length > stashFiles.length ? `, keep ${stashable.length - stashFiles.length}` : ''}</h3>
        <p>Tick what goes in. Everything else stays where it is.</p>
      </div>
      <div class="sheet-body">
        <header>
          <label class="tick-all">
            <input type="checkbox" class="tick" checked={stashFiles.length === stashable.length} indeterminate={stashFiles.length > 0 && stashFiles.length < stashable.length} onchange={pickAll} />
            <span class="meta">{stashFiles.length === stashable.length ? `All ${stashable.length}` : `${stashFiles.length} of ${stashable.length}`}</span>
          </label>
        </header>
        <ul class="windowed" {@attach stashWindow.follow} style:height="{stashWindow.height}px">
          {#each stashWindow.drawn as index (stashRows[index].key)}
            {const r = $derived(stashRows[index])}
            {#if r.type === 'folder'}
              <li class="folder-row" style:--depth={r.depth} style:top="{stashWindow.tops[index]}px" style:height="{rowHeight(r)}px">
                <div class="folder" title={r.path}>{r.name}</div>
              </li>
            {:else}
              {const f = $derived(r.file)}
              <li data-row={index} style:--depth={r.depth} style:top="{stashWindow.tops[index]}px" style:height="{rowHeight(r)}px">
                <label class="pick" title={f.path}>
                  <input type="checkbox" class="tick" data-file-row checked={stashPick.has(f.path)} onchange={() => togglePick(f.path)} />
                  <span class="path">{fileName(f.path)}</span>
                  <span class="part">{stashPart(f)}</span>
                </label>
              </li>
            {/if}
          {/each}
        </ul>
        {#each stashNotes as note (note)}
          <p class="sheet-note">{note}</p>
        {/each}
        <label class="form-field"><span>Stash message</span><input bind:this={stashBox} bind:value={stashMessage} placeholder="Optional" /></label>
      </div>
      <div class="sheet-foot">
        <button type="button" class="btn secondary" onclick={() => (stashing = false)}>Cancel</button>
        <InkButton type="submit" disabled={busy || !stashFiles.length}>Stash {plural(stashFiles.length, 'file')}</InkButton>
      </div>
    </form>
  {:else}
  <div class="lists">
    {#if conflicted.length}
      <section class="conflicts">
        <header><span class="meta">Fix these first · {conflicted.length}</span></header>
        <ul>
          {#each conflicted as f (f.path)}
            <li class={[current?.mode === 'conflict' && current.file === f.path && 'active']}>
              <button class="name" onclick={() => openFile({ mode: 'conflict', file: f.path })} title="Open the conflict tool">
                <span class="code c-!">!</span>
                <span class="path">{f.path}</span>
              </button>
              <button class="btn sm quiet" disabled={busy} title="Resolve with ours" onclick={() => act(() => TakeConflictSide(path, f.path, 'ours'))}>Ours</button>
              <button class="btn sm quiet" disabled={busy} title="Resolve with theirs" onclick={() => act(() => TakeConflictSide(path, f.path, 'theirs'))}>Theirs</button>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
    {#if amend && canAmend}
      <section class="side" aria-label="Files in the last commit">
        <header>
          <span class="meta"><span class="dot last" aria-hidden="true"></span>Last commit · already in{last?.info ? ` · ${last.info.files.length}` : ''}</span>
        </header>
        {#if !last}
          <Loading label="Reading…" />
        {:else if !last.info}
          <p class="empty-side">Its files couldn't be read.</p>
        {:else if !last.info.files.length}
          <p class="empty-side">It changed no files.</p>
        {:else}
          {const id = $derived(last.id)}
          <ul class="windowed" {@attach lastWindow.follow} style:height="{lastWindow.height}px">
            {#each lastWindow.drawn as index (lastRows[index].key)}
              {const r = $derived(lastRows[index])}
              {#if r.type === 'folder'}
                <li class="folder-row" data-row={index} aria-posinset={index + 1} aria-setsize={lastRows.length} style:--depth={r.depth} style:top="{lastWindow.tops[index]}px" style:height="{rowHeight(r)}px">
                  {#if r.collapsible}
                    <button class="folder" aria-expanded={r.open} title={r.path} onclick={() => toggleFolder('last', r.path)}><Icon name="chevron" size={12} />{r.name}/</button>
                  {:else}
                    <div class="folder" title={r.path}>{r.name}</div>
                  {/if}
                </li>
              {:else}
                {const f = $derived(r.file)}
                {const st = $derived(STATUS[f.status] ?? STATUS.M)}
                <li class={[current?.mode === 'commit' && current.commit === id && current.file === f.path && 'active']} data-row={index} aria-posinset={index + 1} aria-setsize={lastRows.length} style:--depth={r.depth} style:top="{lastWindow.tops[index]}px" style:height="{rowHeight(r)}px">
                  <button class="name" data-file-row onclick={() => openFile({ mode: 'commit', commit: id, file: f.path, oldPath: f.oldPath })} title={f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}>
                    <span class="code s-{st.kind}" title={st.label}><Icon name={st.icon} size={14} /><span class="visually-hidden">{st.label}</span></span>
                    <span class="path">{fileName(f.path)}</span>
                    {#if f.oldPath}<span class="from">from {f.oldPath}</span>{/if}
                    {#if f.binary}
                      <span class="binary">binary</span>
                    {:else if f.added || f.deleted}
                      <span class="added">+{f.added}</span>
                      <span class="deleted">−{f.deleted}</span>
                    {/if}
                  </button>
                </li>
              {/if}
            {/each}
          </ul>
          {#if fileQuery.trim() && !lastRows.length}<Empty note="no match" compact>None of its files match that.</Empty>{/if}
        {/if}
      </section>
    {/if}
    {#if wt && files.length === 0}
      <Empty note="all committed" compact>{amend ? 'Nothing new to add: amending rewrites only the message.' : 'Nothing to commit: your working tree matches the last commit.'}</Empty>
    {:else if !wt}
      <section>
        <header><span class="meta">Files</span></header>
      </section>
    {:else if listed.length}
      {#if listed.length >= FILTER_FROM}
        <div class="file-tools"><FileListTools bind:query={fileQuery} bind:tree={fileTree} /></div>
      {/if}
      <section class="side" aria-label="Staged files">
        <header>
          <span class="meta staged-head"><span class="dot staged" aria-hidden="true"></span>Staged · going in · {staged.length}</span>
          {#if staged.length}
            <button class="btn sm text" disabled={busy} onclick={() => unstage([])} title="Unstage every file">Unstage all</button>
          {/if}
        </header>
        {#if !staged.length}
          <p class="empty-side">Nothing staged yet. Use a file's arrow below, or select some and press Stage.</p>
        {:else}
          {@render fileList('staged')}
          {#if fileQuery.trim() && !stagedRows.length}<Empty note="no match" compact>No staged files match that.</Empty>{/if}
        {/if}
      </section>
      <section class="side" aria-label="Unstaged files">
        <header>
          <span class="meta unstaged-head"><span class="dot unstaged" aria-hidden="true"></span>Unstaged · not yet · {unstaged.length}</span>
          {#if unstaged.length}
            {#if confirmDiscard?.at === 'all'}
              {const all = $derived(confirmDiscard.paths)}
              <span class="confirm">
                Discard all unstaged changes?
                <button class="btn sm danger" onclick={() => discard(all)}>Yes</button>
                <button class="btn sm secondary" bind:this={keepAll} onclick={() => (confirmDiscard = null)}>No</button>
              </span>
            {:else}
              <button class="btn sm text" disabled={busy || !stageable.length} onclick={stageAll} title="Stage every file">Stage all</button>
              <button class="btn sm text danger" disabled={busy || !discardable.length} onclick={() => (confirmDiscard = { at: 'all', paths: discardable.map((f) => f.path) })} title="Discard all unstaged changes">Discard all…</button>
            {/if}
          {/if}
        </header>
        {#if !unstaged.length}
          <p class="empty-side">Everything that changed is staged.</p>
        {:else}
          {@render fileList('unstaged')}
          {#if fileQuery.trim() && !unstagedRows.length}<Empty note="no match" compact>No unstaged files match that.</Empty>{/if}
        {/if}
      </section>
    {/if}
    {#if showIgnored}
      <section class="ignored" aria-label="Ignored files">
        <header>
          <span class="meta">Ignored{ignoredList ? ` · ${ignoredList.files.length.toLocaleString()}${ignoredList.truncated ? '+' : ''}` : ''}</span>
          <span class="note">not part of any commit</span>
        </header>
        {#if !ignoredList}
          <Loading label="Reading…" />
        {:else if !ignoredList.files.length}
          <Empty note="nothing hidden" compact>Nothing here is ignored.</Empty>
        {:else}
          <ul class="windowed" {@attach ignoredWindow.follow} style:height="{ignoredWindow.height}px">
            {#each ignoredWindow.drawn as index (ignoredRows[index].key)}
              {const r = $derived(ignoredRows[index])}
              {#if r.type === 'folder'}
                <li class="folder-row" data-row={index} aria-posinset={index + 1} aria-setsize={ignoredRows.length} style:--depth={r.depth} style:top="{ignoredWindow.tops[index]}px" style:height="{ignoredHeight(r)}px">
                  {#if r.collapsible}
                    <button class="folder" aria-expanded={r.open} title={r.path} onclick={() => toggleFolder('ignored', r.path)}><Icon name="chevron" size={12} />{r.name}/</button>
                  {:else}
                    <div class="folder" title={r.path}>{r.name}</div>
                  {/if}
                </li>
              {:else}
                {const item = $derived(r.file.item)}
                <li data-row={index} aria-posinset={index + 1} aria-setsize={ignoredRows.length} style:--depth={r.depth} style:top="{ignoredWindow.tops[index]}px" style:height="{ignoredHeight(r)}px">
                  <button class="name ig" data-file-row title="{item.path}: ignored by {item.rule.pattern} ({where(item.rule.source)} line {item.rule.line})" oncontextmenu={(e) => ignoredMenu(e, item)}>
                    <span class="path">{fileName(r.file.path)}{item.path.endsWith('/') ? '/' : ''}</span>
                    <code class="why">{item.rule.pattern}</code>
                  </button>
                </li>
              {/if}
            {/each}
          </ul>
          {#if ignoredList.truncated}<p class="clean">Showing the first {ignoredList.files.length.toLocaleString()}.</p>{/if}
        {/if}
      </section>
    {/if}
  </div>
  {#if selectedPaths.length}
    <div class="selbar" role="toolbar" aria-label="Selected files" {@attach roving}>
      {#if confirmDiscard?.at === 'selection' && discardSelection.length}
        <span class="ask">{discardQuestion}</span>
        <button class="btn sm danger" disabled={busy} onclick={discardSelected}>Yes</button>
        <button class="btn sm quiet" onclick={() => (confirmDiscard = null)}>No</button>
      {:else}
        <span class="meta">{plural(selectedPaths.length, 'file')} selected</span>
        {#if selection.unstaged.length}<button class="btn sm quiet" disabled={busy} onclick={stageSelected}>Stage</button>{/if}
        {#if selection.staged.length}<button class="btn sm quiet" disabled={busy} onclick={unstageSelected}>Unstage</button>{/if}
        <button class="btn sm quiet" disabled={busy} onclick={() => openStash()}>Stash…</button>
        {#if discardSelection.length}<button class="btn sm quiet" disabled={busy} onclick={() => (confirmDiscard = { at: 'selection' })} title="Discard the selected files' unstaged changes">Discard…</button>{/if}
        <button class="btn sm quiet icon" onclick={clearSelection} title="Clear the selection" aria-label="Clear the selection"><Icon name="close" size={14} /></button>
      {/if}
    </div>
  {/if}
  {/if}

  <form
    class="composer"
    onsubmit={(e) => {
      e.preventDefault()
      void commit()
    }}
  >
    {#if justCommitted && undoNext}
      <p class="committed" role="status">
        Committed <code>{justCommitted.id.slice(0, 7)}</code>
        <button type="button" class="btn sm text" disabled={busy} onclick={undoCommit}>Undo</button>
      </p>
    {/if}
    <label class="what" for="commit-summary">What does this commit do?</label>
    <div class="summary">
      <input id="commit-summary" bind:this={summaryBox} bind:value={summary} aria-label="Commit summary" />
      <span class={['count', summary.length > 72 && 'long']} title="Keep summaries under about 72 characters"
        >{summary.length}</span
      >
    </div>
    <textarea bind:this={bodyBox} class={[!showBody && !body && 'folded']} bind:value={body} placeholder="Why, and anything a reviewer should know" rows="4" aria-label="Commit description"></textarea>
    <div class="row">
      {#if !showBody && !body}
        <button type="button" class="btn sm quiet add-body" onclick={() => (showBody = true)}><Icon name="plus" size={13} />Description</button>
      {/if}
      {#if onMenu}
        <button type="button" class="btn sm quiet" title="Add Co-authored-by, Closes and other trailers" onclick={trailerMenu}><Icon name="plus" size={13} />Trailer</button>
      {/if}
      <label class="form-check" title={wt && !canAmend ? "There's no commit to amend yet" : 'Amend the last commit'}
        ><input type="checkbox" bind:checked={amend} onchange={toggleAmend} disabled={!canAmend && !amend} /> Amend</label
      >
      {#if wt?.signing.enabled}
        <button type="button" class="signed meta" title="commit.gpgsign is set; key: {wt.signing.key || 'default'}. Change in Git Config." onclick={() => gitConfig.showKey(path, 'commit.gpgSign')}
          >Signed · {wt.signing.format}</button
        >
      {/if}
    </div>
    {#if !amend && template?.problem && !summary.trim() && !body.trim()}
      <p class="template-problem" role="note">
        <span>Your commit template, <code>{template.path}</code>, isn't used. {template.problem}</span>
        <button type="button" class="btn sm text" onclick={() => gitConfig.showKey(path, 'commit.template', true)}>Git Config</button>
      </p>
    {:else if !amend && template?.notes?.length}
      <details class="template-notes">
        <summary>Notes from your commit template</summary>
        <pre>{template.notes.join('\n')}</pre>
      </details>
    {/if}
    {#if amend && pushedNote}
      <p class="pushed" role="note" title={pushedTo.length > 2 ? pushedTo.join(', ') : undefined}><Icon name="warning" size={14} /><span>{pushedNote}</span></p>
    {/if}
    {#if wt}
      <p class="identity">
        {#if !wt.identity.name && !wt.identity.email}
          <span class="missing">Git doesn't know who you are yet.</span>
        {:else if author}
          by <span class="who" title={author.full}>{author.shown}</span> ·
          <span title="{wt.identity.name || 'no name'}{wt.identity.email ? ` <${wt.identity.email}>` : ''}">you'll be the committer</span>
        {:else}
          as <span class="who">{wt.identity.name || 'no name'}{#if wt.identity.email}&nbsp;&lt;{wt.identity.email}&gt;{/if}</span>
        {/if}
        <button type="button" class="btn sm text" onclick={() => gitConfig.showKey(path, wt?.identity.email || !wt?.identity.name ? 'user.email' : 'user.name')}
          >{wt.identity.name || wt.identity.email ? 'change' : 'set it in Git Config'}</button
        >
      </p>
    {/if}
    <div class="commit-row">
      {#if commitKeys}<span class="hint meta">{formatShortcut(commitKeys)}</span>{/if}
      <InkButton type="submit" size="lg" arrow disabled={!canCommit}>
        {commitLabel}
      </InkButton>
    </div>
  </form>
</aside>

{#if pushedUndo}
  {const p = $derived(pushedUndo)}
  <PushedUndoDialog {path} verb="Undo" label={p.done.undo} shared={p.shared} onConfirm={takeBack} onClose={() => (pushedUndo = null)} />
{/if}

{#if ignoring}
  <IgnoreDialog
    {path}
    subject={ignoring.subject}
    initial={ignoring.initial}
    onClose={() => (ignoring = null)}
    onDone={(added) => {
      announceIgnore(added)
      void refresh()
    }}
  />
{/if}

<style>
  .btn.pressed {
    background: var(--selected);
  }

  .ignored header {
    gap: 8px;
  }

  .ignored .note {
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-mute);
  }

  .name.ig {
    color: var(--ink-mute);
    font-style: italic;
  }

  .name.ig .why {
    margin-left: auto;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    font-style: normal;
    color: var(--ink-faint);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 45%;
  }

  .panel {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    border-left: 1px solid var(--paper-edge);
    background: var(--paper);
  }

  /* With room for it, the commit form sits beside the files. */
  @container right-panel (min-width: 620px) {
    .panel {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 300px;
      grid-template-rows: auto auto minmax(0, 1fr);
    }

    .composer {
      grid-column: 2;
      grid-row: 1 / -1;
      border-left: 1px solid var(--paper-edge);
    }

    .composer textarea {
      flex: 1;
    }

    .composer textarea.folded {
      display: block;
    }

    .add-body {
      display: none;
    }

    .lists,
    .sheet,
    .selbar {
      grid-column: 1;
    }
  }

  .notice {
    margin: 2px 16px 8px 20px;
    padding: 10px 12px;
    border-radius: var(--r-md);
    background: color-mix(in srgb, var(--warning) 14%, transparent);
    font-size: calc(14px * var(--ui-scale));
    line-height: 1.4;
  }

  .notice strong {
    font-weight: 600;
  }

  .notice.detached {
    background: color-mix(in srgb, var(--accent) 12%, transparent);
  }

  .notice :global(.btn) {
    display: block;
    margin-top: 8px;
  }

  .next {
    margin: 2px 0 0;
    font-size: calc(14px * var(--ui-scale));
    line-height: 1.35;
    color: var(--ink-soft);
  }

  .clean {
    margin: 12px 16px 12px 20px;
    color: var(--ink-soft);
  }

  .tick-all {
    display: flex;
    align-items: center;
    gap: 10px;
    flex: 1;
    min-width: 0;
  }

  .tick {
    flex: none;
    width: 16px;
    height: 16px;
    margin: 0;
    accent-color: var(--accent);
  }

  li .tick {
    margin-left: 12px;
  }

  .file-tools {
    margin: 6px 16px 2px 20px;
  }

  li {
    padding-left: calc(var(--depth, 0) * 14px);
  }

  li.folder-row:hover {
    background: none;
  }

  button.folder {
    display: flex;
    align-items: center;
    gap: 3px;
    width: 100%;
    padding: 2px 0;
    text-align: left;
  }

  button.folder :global(svg) {
    flex: none;
    transition: transform var(--dur-quick);
  }

  button.folder[aria-expanded='true'] :global(svg) {
    transform: rotate(90deg);
  }

  .folder {
    margin: 8px 16px 0 38px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-mute);
  }

  .from,
  .partly,
  .binary {
    flex: none;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-mute);
  }

  /* A submodule's note can run long ("2 new commits · changes inside"): it gives way, and its
     title says it all, while the name keeps its width up to most of the row (#1240). Any
     shrink at all, a fraction of a pixel, would put the name's ellipsis in. */
  .partly.sub-note {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .path.whole {
    flex-shrink: 0;
    max-width: 60%;
  }

  /* A file whose changes are only formatting, read as code. */
  .fmt-only {
    flex: none;
    padding: 0 6px;
    border: 1px dotted var(--ink-faint);
    border-radius: 4px;
    color: var(--ink-mute);
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
  }

  .from {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .added,
  .deleted {
    flex: none;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
  }

  .added,
  .binary {
    margin-left: auto;
  }

  .added {
    color: var(--success);
  }

  .deleted {
    color: var(--danger);
  }

  .committed {
    display: flex;
    align-items: baseline;
    gap: 6px;
    margin: 0;
    font-size: calc(14px * var(--ui-scale));
    color: var(--ink-soft);
  }

  .what {
    font-size: calc(14px * var(--ui-scale));
    color: var(--ink-soft);
  }

  .folded {
    display: none;
  }

  .add-body {
    margin-right: auto;
  }

  .top {
    display: flex;
    align-items: flex-end;
    gap: 8px;
    padding: 16px 16px 6px 20px;
  }

  .title {
    flex: 1;
    min-width: 0;
  }

  h2 {
    margin: 2px 0 0;
    font-size: calc(21px * var(--ui-scale));
    font-weight: 500;
    letter-spacing: -0.015em;
    font-variation-settings:
      'SOFT' 50,
      'WONK' 1;
  }

  .lists {
    flex: 1;
    overflow-y: auto;
  }

  /* The two lists' headings: a filled dot for staged, an open one for not yet. */
  .side header {
    flex-wrap: wrap;
    gap: 4px 10px;
    border-bottom-style: dashed;
    border-bottom-color: var(--hairline);
  }

  .side header > span:first-child {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .side header > .staged-head {
    color: var(--accent-a);
  }

  .side header > .unstaged-head {
    color: var(--accent-c);
  }

  .dot {
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    box-sizing: border-box;
  }

  .dot.staged {
    background: var(--accent-a);
  }

  .dot.unstaged {
    border: 1.5px solid var(--accent-c);
  }

  /* While amending, the last commit's files: already settled, so in the quiet ink (#1228). */
  .dot.last {
    background: var(--ink-mute);
  }

  .empty-side {
    margin: 6px 16px 4px 20px;
    font-size: calc(13px * var(--ui-scale));
    font-style: italic;
    color: var(--ink-mute);
  }

  li.picked {
    background: var(--selected);
  }

  /* With files selected, what to do with them, under the lists. */
  .selbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px;
    margin: 6px 12px 10px 16px;
    padding: 6px 6px 6px 14px;
    border-radius: var(--r-lg);
    background: var(--ink);
    color: var(--paper);
  }

  .selbar .meta {
    flex: 1;
    color: inherit;
  }

  .selbar .btn {
    color: inherit;
  }

  .selbar .btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--paper) 16%, transparent);
  }

  /* A quiet button's hover turns its label to ink, which on this bar is no label at all: paper
     under the pointer too (#1258). */
  .selbar .btn.quiet:hover:not(:disabled) {
    color: inherit;
  }

  .selbar .btn:focus-visible {
    outline-color: var(--paper);
  }

  /* Discard's question, in the bar's own ink: red is for the Yes. */
  .selbar .ask {
    flex: 1;
    font-size: calc(13px * var(--ui-scale));
    font-style: italic;
  }

  .selbar .btn.danger {
    color: var(--on-accent);
  }

  /* The stash sheet, in place of the lists while it's open. */
  .sheet {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin: 4px 12px 12px 16px;
    padding: 16px;
    border-radius: var(--r-lg);
    background: var(--paper-warm);
  }

  .sheet-head h3 {
    margin: 2px 0 0;
    font-size: calc(18px * var(--ui-scale));
    font-weight: 500;
  }

  .sheet-head p {
    margin: 2px 0 0;
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink-soft);
  }

  .sheet-head .hand {
    color: var(--accent-b);
  }

  .sheet-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .sheet-body header {
    margin: 0;
    border-bottom-style: dashed;
    border-bottom-color: var(--hairline);
  }

  .sheet-body ul {
    margin: 0;
    flex: none;
  }

  .sheet-body .folder {
    margin-left: 4px;
  }

  .pick {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-width: 0;
    cursor: pointer;
  }

  .pick .tick {
    margin-left: 4px;
  }

  .pick .path {
    flex: 0 1 auto;
  }

  .part {
    margin-left: auto;
    flex: none;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--ink-mute);
  }

  .sheet-note {
    margin: 0;
    padding-left: 12px;
    border-left: 2px solid color-mix(in srgb, var(--accent-b) 40%, transparent);
    font-size: calc(13px * var(--ui-scale));
    line-height: 1.45;
    color: var(--ink-soft);
  }

  /* Kept out of the scrolling part, so the buttons never slide under the commit form. */
  .sheet-foot {
    flex: none;
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 8px;
    padding-top: 12px;
    border-top: 1px dashed var(--hairline);
  }

  header {
    display: flex;
    align-items: center;
    gap: 4px;
    margin: 12px 16px 2px 20px;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--paper-edge);
  }

  header > span:first-child {
    flex: 1;
    color: var(--ink-soft);
  }

  .conflicts header > span:first-child {
    color: var(--danger);
  }

  ul {
    list-style: none;
    margin: 0 8px;
    padding: 0;
  }

  li {
    display: flex;
    align-items: center;
    padding-right: 6px;
    border-radius: var(--r-sm);
    transition: background-color var(--dur-quick);
  }

  li:hover {
    background: var(--wash-hover);
  }

  li.active {
    background: var(--selected);
  }

  /* A windowed list places each row itself, at the height the row was given: see ListWindow. */
  .windowed {
    position: relative;
  }

  .windowed li {
    position: absolute;
    left: 0;
    right: 0;
    box-sizing: border-box;
  }

  button {
    background: none;
    border: none;
  }

  button:hover:not(:disabled) {
    background: none;
  }

  .name {
    flex: 1;
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
    padding: 6px 12px 6px 10px;
    border-radius: 0;
    text-align: left;
  }

  .path {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-mono);
    font-size: calc(13px * var(--ui-scale));
  }

  /* Row actions appear on hover or focus, so the list reads calmly. */
  .landed {
    animation: row-land calc(var(--dur-enter) * 2) var(--ease-ink);
  }

  /* Row actions (stage, unstage, discard) show on hover, focus or selection. */
  .row-act {
    opacity: 0;
    transition:
      opacity var(--dur-quick),
      background-color var(--dur-quick),
      transform var(--dur-base) var(--ease-ink);
  }

  li:hover .row-act,
  li.active .row-act,
  li.picked .row-act,
  li:focus-within .row-act {
    opacity: 1;
  }

  .row-act.danger-act {
    color: var(--danger);
  }

  .code {
    display: inline-flex;
    flex: none;
  }

  .s-added {
    color: var(--success);
  }

  .s-modified {
    color: var(--warning);
  }

  .s-deleted,
  .s-conflict {
    color: var(--danger);
  }

  .s-renamed {
    color: var(--accent-a);
  }

  .s-untracked {
    color: var(--ink-mute);
  }

  .confirm {
    display: flex;
    gap: 2px;
    align-items: center;
    font-size: calc(13px * var(--ui-scale));
    font-style: italic;
    color: var(--danger);
  }

  .composer {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 14px 16px 16px 20px;
    border-top: 1px solid var(--paper-edge);
    background: var(--paper-warm);
  }

  .label {
    color: var(--ink-soft);
  }

  .summary {
    display: flex;
    gap: 8px;
    align-items: center;
  }

  input:not([type='checkbox']),
  textarea {
    flex: 1;
    padding: 7px 10px;
    border-radius: var(--r-sm);
    font-size: calc(14px * var(--ui-scale));
    resize: vertical;
  }

  input:not([type='checkbox']):focus,
  textarea:focus {
    border-color: var(--link);
    outline: none;
    box-shadow: 0 0 0 3px var(--selection);
  }

  .count {
    min-width: 22px;
    text-align: right;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-mute);
  }

  .count.long {
    color: var(--warning);
  }

  /* Wraps between its items, not inside them, when the panel is narrow. */
  .row {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 4px 8px;
  }

  .row > :global(*) {
    white-space: nowrap;
  }

  /* Amend before the first commit: there's nothing to amend, so its word fades with the box. */
  .form-check:has(input:disabled) {
    color: var(--ink-mute);
  }

  .signed {
    padding: 0;
    background: none;
    border: none;
    color: var(--success);
  }

  .signed:hover:not(:disabled) {
    background: none;
    text-decoration: underline;
  }

  .identity {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 6px;
    margin: 0;
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink-mute);
  }

  .who {
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--ink-soft);
  }

  .missing {
    color: var(--warning);
  }

  /* Amending a commit a remote branch already has (#1228): as the panel's notices look. */
  .pushed {
    display: flex;
    gap: 8px;
    margin: 0;
    padding: 6px 10px;
    border-radius: var(--r-md);
    background: color-mix(in srgb, var(--warning) 14%, transparent);
    font-size: calc(13px * var(--ui-scale));
    line-height: 1.4;
  }

  .pushed :global(svg) {
    flex: none;
    margin-top: 2px;
    color: var(--warning);
  }

  /* The commit template's comment lines (#1237): guidance for writing the message, never part of
     it. Kept as written, since templates draw rulers to type against. */
  .template-notes {
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink-mute);
  }

  .template-notes summary {
    width: fit-content;
    cursor: pointer;
  }

  .template-notes pre {
    max-height: 12em;
    margin: 6px 0 0;
    overflow: auto;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    line-height: 1.45;
    color: var(--ink-soft);
  }

  .template-problem {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 6px;
    margin: 0;
    font-size: calc(13px * var(--ui-scale));
    line-height: 1.4;
    color: var(--ink-mute);
  }

  .template-problem code {
    overflow-wrap: anywhere;
  }

  .commit-row {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 12px;
    margin-top: 2px;
  }

  .hint {
    color: var(--ink-faint);
  }

  /* Less motion: the system asks for it, or the theme is High Contrast (data-less-motion, #1163). */
  :global(:root[data-less-motion]) li,
  :global(:root[data-less-motion]) .row-act {
    transition: none;
  }
</style>
