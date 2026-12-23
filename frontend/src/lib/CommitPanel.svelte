<script lang="ts">
  import { errorText } from './errors'
  import { CancelDownload, CommitDetail, CommitNotes, CommitSignatures, DescribeCommit, DownloadFiles, FormattingOnly, HistoryChanges, SetCommitNote, TrailerFilterLines } from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
  import Busy from './ui/Busy.svelte'
  import { fileMark, type HistoryChange, type HistoryOptions } from './filters/history'
  import type { FindOptions } from './find/find'
  import { prefs } from './prefs.svelte'
  import type { MenuItem } from './ContextMenu.svelte'
  import { focusPathItem } from './focusPathItem'
  import { fileItems, showItem } from './outside'
  import { commands } from './commands.svelte'
  import { linkTitle, type LinkPart } from './links/links'
  import { linkStore } from './links/links.svelte'
  import type * as aihelp from '../../bindings/github.com/git-revenge/gitrevenge/internal/aihelp/models.js'
  import type * as app from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/models.js'
  import type * as git from '../../bindings/github.com/git-revenge/gitrevenge/internal/git/models.js'
  import { openInBrowser, copyText } from './native'
  import { provideCommands } from './commands.svelte'
  import { adjacentFile, FILTER_FROM, fileName, fileRows, readTreeChoice, type FileRow } from './fileList'
  import FileListTools from './FileListTools.svelte'
  import { ListWindow } from './listWindow.svelte'
  import { TWO_COLUMNS } from './rightPanel'
  import { formatTime, type RefLabel } from './graph/draw'
  import { afterSaid, firstInSaid } from './describe'
  import { diffToolItems } from './difftool.svelte'
  import RefChip from './graph/RefChip.svelte'
  import type { DiffTarget } from './diff/DiffView.svelte'
  import { session } from './session.svelte'
  import { commitSubmoduleNote, openSubmodule } from './submodule'
  import { reflow } from './text'
  import { asPerson, groupTrailers, lineKey, valueParts } from './trailers'
  import { HELP_PANEL_CAVEAT, helpSource, helpTrailer } from './graph/help'
  import { keyId, pinLabel } from './filters/filters'
  import { shownAs, writtenAs } from './people'
  import Lazy from './ui/Lazy.svelte'
  import Icon, { type IconName } from './ui/Icon.svelte'
  import Loading from './ui/Loading.svelte'

  // Markdown brings marked, the app's biggest library: load it the first time a message is shown,
  // to keep it out of the startup chunk.
  const markdown = () => import('./Markdown.svelte')

  let {
    path,
    commitId,
    refs = [],
    openFile,
    onActions,
    onReveal,
    current,
    onSearch,
    onAuthor,
    onMenu,
    showNotes = 0,
    filterSig = '',
    pinnedKeys = [],
    onPin,
    history = null,
  }: {
    /** The history search in the smart filter (#982): the files where its text changed lead
     * the Files list, and a file opened here marks the text. key names its options. */
    history?: { key: string; found?: number; options: HistoryOptions } | null
    /** Goes up each time the graph's note mark is clicked: the notes come into view. */
    showNotes?: number
    /** Opens a menu at this position, such as a smart link's. */
    onMenu?: (items: MenuItem[], x: number, y: number) => void
    path: string
    commitId: string
    /** Names the smart filter that's on, or "" with none: the trailers it picks on this commit
     * are marked, and looked up again whenever this changes. */
    filterSig?: string
    /** The trailer keys pinned to the graph's rows, by ID, and how to pin or unpin one: a
     * pin beside each key in the Trailers tab. Without onPin there's none. */
    pinnedKeys?: string[]
    onPin?: (key: string, on: boolean) => void
    /** Labels for the branches and tags on the commit. */
    refs?: RefLabel[]
    openFile: (t: DiffTarget) => void
    /** The diff currently open, to highlight its file. */
    current?: DiffTarget | null
    /** Searches the graph, e.g. for other commits with the same trailer. */
    onSearch?: (query: string) => void
    /** Asks for the card about the commit's author, by the button that names them, which is
     * handed over so the card can sit under it and give the focus back. Without it the name
     * searches for their commits. */
    onAuthor?: (commit: string, name: string, from: HTMLElement) => void
    /** Opens the commit's menu at this position. */
    onActions?: (x: number, y: number) => void
    /** Shows another commit in the graph, such as a parent. */
    onReveal?: (id: string) => void
  } = $props()

  /** The graph search for commits sharing this trailer: by name for a person. */
  function trailerQuery(key: string, value: string): string {
    return `${key}: ${asPerson(value)?.name ?? value}`
  }

  // The trailers of this commit that the smart filter picks: they're why it's in the graph,
  // or why it kept its ink. A person is matched as the filter shows them, which only the
  // backend knows, so it says which lines.
  let pickedLines = $state<string[]>([])
  $effect(() => {
    const id = commitId
    if (!filterSig) {
      pickedLines = []
      return
    }
    let stale = false
    void TrailerFilterLines(path, id)
      .then((lines) => {
        if (!stale) pickedLines = (lines ?? []).map((l) => lineKey(l.key, l.value))
      })
      .catch(() => {})
    return () => {
      stale = true
    }
  })
  const isPicked = (key: string, value: string) => pickedLines.includes(lineKey(key, value))
  /** A trailer key as this commit writes it: the grouped view shows keys its own way, and a
   * pin is named, and kept, by the key itself. */
  const keyAsWritten = (key: string) => info?.commit.trailers.find((t) => keyId(t.key) === keyId(key))?.key ?? key
  const PICKED = 'The smart filter picked this'

  // Go sends a nil list as null: normalised once here, so the panel can treat lists as lists.
  type Info = Omit<app.CommitInfo, 'files' | 'commit' | 'help'> & {
    files: git.FileChange[]
    help: aihelp.Help[]
    commit: Omit<git.CommitDetail, 'parents' | 'trailers'> & { parents: string[]; trailers: git.Trailer[] }
  }
  const asInfo = (res: app.CommitInfo): Info => ({ ...res, files: res.files ?? [], help: res.help ?? [], commit: { ...res.commit, parents: res.commit.parents ?? [], trailers: res.commit.trailers ?? [] } })

  let info = $state<Info | null>(null)

  // Which tab shows. It stays put as you move between commits, and is remembered across
  // sessions; a commit it can't apply to shows the message instead, without forgetting it.
  type Tab = 'message' | 'files' | 'trailers' | 'details'
  const TAB_LABELS: Record<Tab, string> = { message: 'Message', files: 'Files', trailers: 'Trailers', details: 'Details' }
  const TAB_KEY = 'gitrevenge.commitTab'
  let chosenTab = $state<Tab>(readTab())
  function readTab(): Tab {
    try {
      const saved = localStorage.getItem(TAB_KEY)
      return saved && saved in TAB_LABELS ? (saved as Tab) : 'message'
    } catch {
      return 'message'
    }
  }
  function chooseTab(t: Tab) {
    chosenTab = t
    try {
      localStorage.setItem(TAB_KEY, t)
    } catch {
      // Storage unavailable; the choice lasts for this session only.
    }
  }

  let panelWidth = $state(0)
  /** With room for it, the files stay beside the other tabs instead of being one of them. */
  let wide = $derived(panelWidth >= TWO_COLUMNS)
  let tabs = $derived.by(() => {
    const out: Tab[] = wide ? ['message'] : ['message', 'files']
    if (info?.commit.trailers.length) out.push('trailers')
    out.push('details')
    return out
  })
  let tab = $derived(tabs.includes(chosenTab) ? chosenTab : 'message')

  /** Arrow keys move along the tabs, as a tab list should. */
  function tabKey(e: KeyboardEvent, t: Tab) {
    const i = tabs.indexOf(t)
    const to = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i - 1 + tabs.length) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1
    if (to < 0) return
    e.preventDefault()
    chooseTab(tabs[to])
    const list = (e.currentTarget as HTMLElement).parentElement
    list?.querySelectorAll<HTMLElement>('[role=tab]')[to]?.focus()
  }

  let fileQuery = $state('')
  let fileTree = $state(readTreeChoice())
  let closedFolders = $state(new Set<string>())
  let rows = $derived(fileRows(info?.files ?? [], { query: fileQuery, tree: fileTree, closed: closedFolders }))
  function toggleFolder(path: string) {
    closedFolders = new Set(closedFolders.has(path) ? [...closedFolders].filter((p) => p !== path) : [...closedFolders, path])
  }
  /** A row's height in pixels: a file, a folder of the tree, or a folder heading, each with the
   * line under it. Each row is given its height from here, so what's drawn can't drift from
   * what the window works out. */
  const rowHeight = (r: FileRow<unknown>) => (r.type === 'file' ? 29 : r.collapsible ? 31 : 25)
  // Only the rows in view are in the DOM, so a commit of tens of thousands of files stays quick.
  const fileWindow = new ListWindow(() => rows, rowHeight)
  /** A folder at the top of the list has space above it (8px over a heading, 2px over a tree's
   * folder), which used to fold into the 6px under the filter box. Rows placed by the list
   * don't do that, so the list is pulled up by what would have folded away. */
  let toolsGap = $derived((info?.files.length ?? 0) >= FILTER_FROM && rows[0]?.type === 'folder' ? `${rows[0].collapsible ? -2 : -6}px` : undefined)
  // A filter is for the commit it was typed on.
  $effect(() => {
    void commitId
    fileQuery = ''
  })

  // Moving between files while reading their diffs.
  provideCommands(() => {
    if (current?.mode !== 'commit') return []
    const step = (d: 1 | -1) => () => {
      const f = adjacentFile(rows, current?.file, d)
      if (f) showFile(f)
    }
    return [
      { id: 'diff.nextFile', group: 'View', title: 'Next file', keywords: 'diff', shortcut: 'Alt+ArrowDown', run: step(1) },
      { id: 'diff.prevFile', group: 'View', title: 'Previous file', keywords: 'diff', shortcut: 'Alt+ArrowUp', run: step(-1) },
    ]
  })

  /** How many of a long Cc list show until asked for the rest. */
  const CC_SHOWN = 2
  let ccOpen = $state(false)
  $effect(() => {
    void commitId
    ccOpen = false
  })

  let copied = $state(false)
  let copiedTimer: ReturnType<typeof setTimeout> | undefined
  async function copySha(id: string) {
    try {
      copied = (await copyText(id)) !== false
    } catch {
      copied = false
    }
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => (copied = false), 1500)
  }

  const STATUS_ICONS: Record<string, IconName> = { A: 'st-added', M: 'st-modified', T: 'st-modified', D: 'st-deleted', R: 'st-renamed', C: 'st-renamed' }
  const STATUS_KINDS: Record<string, string> = { A: 'added', M: 'modified', T: 'modified', D: 'deleted', R: 'renamed', C: 'renamed' }

  // git notes on the commit, from every notes ref; the default ref's note can be edited.
  let notes = $state<git.Note[]>([])
  let notesError = $state('')
  let noteDraft = $state<string | null>(null)
  let noteBusy = $state(false)
  const DEFAULT_NOTES = 'refs/notes/commits'
  let ownNote = $derived(notes.find((n) => n.ref === DEFAULT_NOTES))
  /** The notes, to bring into view when the graph's note mark asks for them. */
  let notesEl = $state<HTMLElement>()
  let notesAsked = 0
  let notesShown = 0
  $effect(() => {
    if (!showNotes) return
    // The notes are on the Details tab. Going there for a note isn't a choice of tab to keep.
    if (showNotes !== notesAsked) {
      notesAsked = showNotes
      chosenTab = 'details'
    }
    if (showNotes === notesShown || !notes.length || !notesEl) return
    notesShown = showNotes
    notesEl.scrollIntoView({ block: 'nearest' })
  })

  async function loadNotes(id: string) {
    try {
      const res = await CommitNotes(path, id)
      if (id === commitId) {
        notes = res ?? []
        notesError = ''
      }
    } catch (e) {
      // Not the same as having no notes, so it's worth saying.
      if (id === commitId) notesError = errorText(e)
    }
  }

  $effect(() => {
    const id = commitId
    notes = []
    noteDraft = null
    void loadNotes(id)
  })

  async function saveNote(text: string) {
    const id = commitId
    noteBusy = true
    try {
      await session.run(() => SetCommitNote(path, id, text))
      noteDraft = null
      await loadNotes(id)
    } finally {
      noteBusy = false
    }
  }

  /** git's verdict on the selected commit's signature, for signed commits. */
  let sig = $state<git.SignatureCheck | null>(null)

  $effect(() => {
    const id = commitId
    const signed = info?.commit.id === id && info.commit.signed
    sig = null
    if (!signed) return
    void CommitSignatures(path, [id])
      .then((checks) => {
        if (id === commitId) sig = checks?.[0] ?? null
      })
      // The signature is decoration: a failure just means no mark.
      .catch(() => {})
  })

  // Where the commit stands among the tags (#940). Read only while Details shows it: on the
  // kernel it takes about a second, and the backend stops the last one when a newer comes.
  let described = $state<git.Described | null>(null)
  let describeFailed = $state(false)
  $effect(() => {
    const id = commitId
    described = null
    describeFailed = false
    if (tab !== 'details' || !id) return
    void DescribeCommit(path, id)
      .then((d) => {
        if (id === commitId) described = d
      })
      .catch(() => {
        if (id === commitId) describeFailed = true
      })
  })
  let copiedTag = $state('')
  async function copyTag(text: string) {
    copiedTag = (await copyText(text).catch(() => false)) === false ? '' : text
    setTimeout(() => {
      if (copiedTag === text) copiedTag = ''
    }, 1500)
  }

  const SIG_TEXT: Record<string, string> = {
    good: 'Verified',
    bad: 'Bad signature',
    unknown: "Can't verify: unknown or untrusted key",
    expired: 'Expired signature or key',
    revoked: 'Revoked key',
  }
  /** Turns web addresses and the repository's smart links into links. */
  let linker = $derived(linkStore.linker(path))

  /** A smart link's menu: open it, copy it, or find other commits that mention it. */
  function linkMenu(e: MouseEvent, part: LinkPart) {
    if (!onMenu || !part.href) return
    e.preventDefault()
    const href = part.href
    const copy = (text: string) => void copyText(text).catch(() => false)
    onMenu(
      [
        { label: part.rule ? `Open ${part.text} in ${part.rule}` : 'Open in your browser', icon: 'external', run: () => openInBrowser(href) },
        { label: 'Copy link', icon: 'copy', separator: true, run: () => copy(href) },
        ...(part.rule ? [{ label: `Copy ${part.text}`, run: () => copy(part.text) }] : []),
        ...(part.rule && onSearch ? [{ label: `Find commits mentioning ${part.text}`, icon: 'search' as const, run: () => onSearch?.(part.text) }] : []),
        ...(part.rule ? [{ label: 'Edit links in Settings…', icon: 'gear' as const, separator: true, run: () => void (commands.settingsOpen = true) }] : []),
      ],
      e.clientX,
      e.clientY,
    )
  }

  // Messages render as markdown; the raw text is a toggle away, remembered across sessions.
  const RAW_KEY = 'gitrevenge.rawMessages'
  let raw = $state(readRaw())
  function readRaw(): boolean {
    try {
      return localStorage.getItem(RAW_KEY) === 'on'
    } catch {
      return false
    }
  }
  function toggleRaw() {
    raw = !raw
    try {
      localStorage.setItem(RAW_KEY, raw ? 'on' : 'off')
    } catch {
      // Storage unavailable; the choice lasts for this session only.
    }
  }

  function openLink(e: MouseEvent, href: string) {
    e.preventDefault()
    openInBrowser(href)
  }

  const statusNames: Record<string, string> = {
    A: 'Added',
    M: 'Modified',
    D: 'Deleted',
    R: 'Renamed',
    C: 'Copied',
    T: 'Type changed',
  }

  // Load whenever the selected commit changes; drop answers for a commit no longer selected.
  $effect(() => {
    const id = commitId
    info = null
    void session.run(() => CommitDetail(path, id)).then((res) => {
      if (res && id === commitId) info = asInfo(res)
    })
  })

  // In a partial clone, a commit's line counts need its files' contents (#1010): the panel
  // shows the names at once and downloads them by itself, as a file opened would, with Stop.
  // Once per commit: what still won't come waits for Download. The state names its commit,
  // so another commit's never shows.
  let countsState = $state<{ id: string; phase: 'downloading' | 'stopped' | 'failed'; error: string } | null>(null)
  let counts = $derived(countsState?.id === commitId ? countsState.phase : 'idle')
  let countsError = $derived(countsState?.id === commitId ? countsState.error : '')
  let countsToken = ''
  let countsTried = ''

  $effect(() => {
    const id = commitId
    const missing = info?.countsMissing ?? []
    if (!missing.length || countsTried === id) return
    countsTried = id
    void downloadCounts(id, [...missing])
  })

  async function downloadCounts(id: string, ids: string[]) {
    const mine = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    countsToken = mine
    countsState = { id, phase: 'downloading', error: '' }
    try {
      await DownloadFiles(path, mine, ids)
      if (countsToken !== mine) return
      const res = await CommitDetail(path, id)
      if (countsToken !== mine) return
      if (id === commitId) info = asInfo(res)
      countsState = res.countsMissing?.length ? { id, phase: 'failed', error: '' } : null
    } catch (err) {
      if (countsToken !== mine) return
      const text = errorText(err)
      countsState = /cancel|stopp?ed|killed|interrupt/i.test(text) ? { id, phase: 'stopped', error: '' } : { id, phase: 'failed', error: text }
    }
  }

  function stopCounts() {
    if (countsState) countsState = { ...countsState, phase: 'stopped' }
    const token = countsToken
    countsToken = ''
    void CancelDownload(token)
  }

  function showFile(f: git.FileChange) {
    openFile({ mode: 'commit', commit: commitId, file: f.path, oldPath: f.oldPath, find: historyFind })
  }

  /** A changed file's menu (#939): its change in the diff tool, when one is set, and its path. A
   * submodule's change has no file to diff or blame (#1240): it opens as a tab instead. */
  function fileMenu(e: MouseEvent, f: git.FileChange) {
    if (!onMenu) return
    e.preventDefault()
    const sub = !!f.submodule
    // One that isn't checked out here has no repository to open.
    const here = f.status !== 'D' && f.move?.unknown !== 'not-checked-out'
    onMenu(
      [
        ...(sub && here ? [{ label: `Open ${fileName(f.path)} as a tab`, icon: 'folder-open' as const, run: () => openSubmodule(path, f.path) }] : []),
        ...(sub ? [] : diffToolItems(path, { mode: 'commit', commit: commitId, file: f.path, oldPath: f.oldPath })),
        // Its blame with the track's handle on this commit (#1083); a deleted file has none.
        ...(f.status === 'D' || sub ? [] : [{ label: 'Blame at this commit', icon: 'blame' as const, run: () => openFile({ mode: 'blame', file: f.path, commit: commitId }) }]),
        // The file as it is in the working tree, in other apps (#1236). One this commit deleted
        // has only its folder.
        ...fileItems(path, f.path, { editor: f.status !== 'D' && !sub, separator: true }),
        focusPathItem(path, f.path),
        { label: 'Copy path', icon: 'copy', run: () => void copyText(f.path).catch(() => false) },
      ],
      e.clientX,
      e.clientY,
    )
  }

  /** A folder heading's menu (#1060): the timeline focused on it, and its path. */
  function folderMenu(e: MouseEvent, dir: string) {
    if (!onMenu || !dir) return
    e.preventDefault()
    onMenu(
      [
        focusPathItem(path, `${dir}/`),
        { label: 'Copy path', icon: 'copy', run: () => void copyText(dir).catch(() => false) },
        showItem(path, dir),
      ],
      e.clientX,
      e.clientY,
    )
  }

  // The files where the history search's text changed in this commit, and by how much.
  // The answer is kept with the commit and search it's for, so another commit's list never
  // shows while this one's is asked for.
  let historyAnswer = $state<{ id: string; key: string; changes: HistoryChange[] } | null>(null)
  let historyChanges = $derived(historyAnswer && historyAnswer.id === commitId && historyAnswer.key === history?.key ? historyAnswer.changes : [])
  // Asked again as the search finds more: the commit may not have been found when selected.
  let historyAt = $derived(history ? `${history.key}\n${history.found ?? -1}` : '')
  $effect(() => {
    const id = commitId
    const key = history?.key
    void historyAt
    if (!key) return
    void HistoryChanges(path, [id])
      .then((got) => {
        if (id === commitId && key === history?.key) historyAnswer = { id, key, changes: ((got as Record<string, HistoryChange[]> | null)?.[id] ?? []) as HistoryChange[] }
      })
      .catch(() => {})
  })
  /** The history search as the diff marks its text: what a file opened here shows. */
  let historyFind = $derived<FindOptions | undefined>(
    history ? { text: history.options.text, matchCase: history.options.matchCase, regex: history.options.regex, wholeWord: false, untracked: false, rev: '', paths: [] } : undefined,
  )
  /** A file in the list by its path, to open the one where the text changed. */
  const fileAt = (file: string) => info?.files.find((f) => f.path === file)

  /** Files whose changes are only formatting, read as code. They're found after the list loads. */
  let formatOnly = $state(new Set<string>())
  $effect(() => {
    const id = commitId
    const changed = (info?.files ?? []).filter((f) => f.status === 'M' && !f.binary && !f.submodule).map((f) => f.path)
    formatOnly = new Set()
    if (!changed.length || !prefs.diffCode) return
    void FormattingOnly(path, 'commit', id, changed)
      .then((got) => {
        if (id === commitId) formatOnly = new Set(got)
      })
      .catch(() => {})
  })
  import Empty from './ui/Empty.svelte'
</script>

{#snippet trailerValue(key: string, value: string)}
  {const who = $derived(asPerson(value))}
  {#if who}
    {who.name}<span class="email" title={who.email}>{who.email}</span>
  {:else}
    {#each valueParts(value, linker) as part, k (k)}{#if part.href}<a href={part.href} title={linkTitle(part)} class={[part.rule && 'smart']} onclick={(e) => openLink(e, part.href!)} oncontextmenu={(e) => linkMenu(e, part)}>{part.text}</a>{:else}{part.text}{/if}{/each}
  {/if}
  {#if onSearch && key !== 'stable'}
    <button class="find" title="Find commits with this trailer" aria-label="Find commits with {trailerQuery(key, value)}" onclick={() => onSearch(trailerQuery(key, value))}><Icon name="search" size={13} /></button>
  {/if}
{/snippet}

<!-- The pin beside a key: its values show on the graph's rows while it's pinned. -->
{#snippet pinFor(key: string)}
  {#if onPin}
    {const pinned = $derived(pinnedKeys.includes(keyId(key)))}
    {const written = $derived(keyAsWritten(key))}
    <button class={['pin', pinned && 'on']} aria-pressed={pinned} aria-label={pinLabel(written, pinned)} title={pinLabel(written, pinned)} onclick={() => onPin(written, !pinned)}><Icon name="pin" size={12} /></button>
  {/if}
{/snippet}

{#snippet trailerSection(title: string, rows: { key: string; label: string; values: string[] }[])}
  <section class="trailer-section">
    <h3>{title}</h3>
    <dl class="trailers">
      {#each rows as row (row.key)}
        <dt class="meta">{row.label}{@render pinFor(row.key)}</dt>
        <dd class="trailer-values">
          {#each row.values as v, i (i)}<span class={['trailer', isPicked(row.key, v) && 'picked', helpTrailer(info?.help, row.key, v) && 'helped']} title={isPicked(row.key, v) ? PICKED : undefined}>{@render trailerValue(row.key, v)}</span>{/each}
        </dd>
      {/each}
    </dl>
  </section>
{/snippet}

{#snippet fileList()}
  {#if history && historyChanges.length}
    <!-- The files where the history search's text came or went lead the list (#982). -->
    <div class="files-head">
      <span class="meta label">Where <span class="found-text">{history.options.text}</span> changed</span>
    </div>
    <ul class="changed-here" aria-label="Where {history.options.text} changed">
      {#each historyChanges as c (c.file)}
        {const m = $derived(fileMark(c))}
        {const f = $derived(fileAt(c.file))}
        <li>
          <button
            class={['file-row', current?.mode === 'commit' && current.commit === commitId && current.file === c.file && 'active']}
            disabled={!f}
            title={c.file}
            onclick={() => f && showFile(f)}
          >
            <span class="file">{fileName(c.file)}</span>
            <span class="change {m.tone}">{m.label}<span class="visually-hidden">: {m.tone === 'plus' ? 'brings it in' : m.tone === 'minus' ? 'takes it out' : 'changes a line with it'}</span></span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
  <div class="files-head">
    <span class="meta label">Files changed</span>
    {#if info && info.commit.parents.length > 1}<span class="merge-note" title="Changes are shown against the first parent">First parent</span>{/if}
  </div>
  {#if counts === 'downloading'}
    <p class="counts-note" role="status">
      <Busy /> Downloading this commit’s files for their line counts…
      <button class="btn text" onclick={stopCounts}>Stop</button>
    </p>
  {:else if (counts === 'stopped' || counts === 'failed') && info?.countsMissing?.length}
    <p class="counts-note" role="status">
      {counts === 'failed' && countsError ? `The line counts couldn’t be downloaded: ${countsError}` : 'Line counts need this commit’s files, which this partial clone hasn’t got yet.'}
      <button class="btn text" onclick={() => void downloadCounts(commitId, [...(info?.countsMissing ?? [])])}>Download</button>
    </p>
  {/if}
  {#if (info?.files.length ?? 0) >= FILTER_FROM}
    <div class="file-tools"><FileListTools bind:query={fileQuery} bind:tree={fileTree} /></div>
  {/if}
  <div class="files" style:margin-top={toolsGap}>
    <ul {@attach fileWindow.follow} style:height="{fileWindow.height}px">
      {#each fileWindow.drawn as index (rows[index].key)}
        {const r = $derived(rows[index])}
        {#if r.type === 'folder'}
          <li class="folder-row" data-row={index} aria-posinset={index + 1} aria-setsize={rows.length} style:--depth={r.depth} style:top="{fileWindow.tops[index]}px" style:height="{rowHeight(r)}px">
            {#if r.collapsible}
              <button class="folder" aria-expanded={r.open} title={r.path} onclick={() => toggleFolder(r.path)} oncontextmenu={(e) => folderMenu(e, r.path)}><Icon name="chevron" size={12} />{r.name}/</button>
            {:else}
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <div class="folder" title={r.path} oncontextmenu={(e) => folderMenu(e, r.path)}>{r.name}</div>
            {/if}
          </li>
        {:else}
          {const f = $derived(r.file)}
          <li data-row={index} aria-posinset={index + 1} aria-setsize={rows.length} style:--depth={r.depth} style:top="{fileWindow.tops[index]}px" style:height="{rowHeight(r)}px">
            <button
              class={['file-row', current?.mode === 'commit' && current.commit === commitId && current.file === f.path && 'active']}
              data-file-row
              onclick={() => showFile(f)}
              oncontextmenu={(e) => fileMenu(e, f)}
              title={f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}
            >
              <span class="code s-{STATUS_KINDS[f.status] ?? 'modified'}" title={statusNames[f.status] ?? f.status}><Icon name={STATUS_ICONS[f.status] ?? 'st-modified'} size={14} /><span class="visually-hidden">{statusNames[f.status] ?? f.status}</span></span>
              <span class="file">{fileName(f.path)}</span>
              {#if f.oldPath}<span class="from">from {f.oldPath}</span>{/if}
              {#if formatOnly.has(f.path)}
                <span class={['fmt-only', prefs.diffHideFormatting && 'hidden']} title={prefs.diffHideFormatting ? 'Nothing left once formatting is hidden' : 'Only how the code is written changed'}
                  >{prefs.diffHideFormatting ? 'nothing once formatting is hidden' : 'formatting only'}</span
                >
              {/if}
              {#if f.submodule}
                <!-- A commit that moved, not lines (#1240). -->
                <span class="binary">{commitSubmoduleNote(f)}</span>
              {:else if f.binary}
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
    {#if fileQuery.trim() && !rows.length}<Empty note="no match" compact>No files match that.</Empty>{/if}
  </div>
{/snippet}

<aside class="panel" aria-label="Commit details" bind:clientWidth={panelWidth}>
  <span class="blob" aria-hidden="true"></span>
  {#if !info}
    <Loading />
  {:else}
    {const c = $derived(info.commit)}
    {const author = $derived(shownAs(info.author, c.author))}
    {const committer = $derived(shownAs(info.committer, c.committer))}
    {const authorSays = $derived(writtenAs(info.author, c.author))}
    {const committerSays = $derived(writtenAs(info.committer, c.committer))}
    <header>
      <h2>{#each linker.parts(c.subject, 'message') as part, k (k)}{#if part.href}<a href={part.href} title={linkTitle(part)} class={[part.rule && 'smart']} onclick={(e) => openLink(e, part.href!)} oncontextmenu={(e) => linkMenu(e, part)}>{part.text}</a>{:else}{part.text}{/if}{/each}</h2>
      <div class="who">
        {#if onAuthor}
          <button class="author" aria-haspopup="dialog" onclick={(e) => onAuthor(c.id, author.name, e.currentTarget)} title="About {author.name}">{author.name}</button>
        {:else}
          <button class="author" onclick={() => onSearch?.(author.name)} title="Find commits by {author.name}">{author.name}</button>
        {/if}
        <span class="when">{formatTime(c.author.time)}</span>
      </div>
      {#if authorSays}
        <!-- A mailmap changes who is shown, never the commit. -->
        <p class="says">This commit says <span class="as-said" title={authorSays}>{authorSays}</span></p>
      {/if}
      <div class="ids">
        <button class="btn sm secondary sha" onclick={() => copySha(c.id)} title="Copy the full SHA" aria-label="Copy SHA {c.id.slice(0, 7)}"
          >{#if copied}Copied{:else}{c.id.slice(0, 7)}{/if}<Icon name={copied ? 'check' : 'copy'} size={13} /></button
        >
        {#if info.edge}
          <!-- A shallow clone's edge: its parents are on the server only (#1006). -->
          <span class="edge-note" title="This clone's history stops here: {c.parents.map((p) => p.slice(0, 7)).join(', ')} {c.parents.length === 1 ? "wasn't" : "weren't"} fetched"
            >{c.parents.length === 1 ? 'parent' : 'parents'} not fetched</span
          >
        {:else}
          {#each c.parents as p (p)}
            <button class="btn sm text" onclick={() => onReveal?.(p)} title="Show this parent in the graph">parent {p.slice(0, 7)}</button>
          {/each}
        {/if}
        {#if info.commit.signed && sig}
          <span class="sig-mark sig-{sig.status}" title={SIG_TEXT[sig.status] ?? 'Unsigned'}><Icon name={sig.status === 'good' ? 'check' : 'warning'} size={13} />{sig.status === 'good' ? 'Verified' : 'Signature'}</span>
        {/if}
        <span class="spacer"></span>
        {#if onActions}
          <button class="btn sm quiet" onclick={(e) => onActions?.(e.clientX, e.clientY)}>Actions<Icon name="chevron" size={13} /></button>
        {/if}
      </div>
      {#if refs.length}
        <div class="refs" aria-label="Branches and tags on this commit">
          {#each refs as l (l.ref.name)}<RefChip label={l} />{/each}
        </div>
      {/if}
    </header>

    <div class="tabs" role="tablist" aria-label="Commit">
      {#each tabs as t (t)}
        <button role="tab" id="commit-tab-{t}" class={['tab', tab === t && 'active']} aria-selected={tab === t} aria-controls="commit-panel" tabindex={tab === t ? 0 : -1} onclick={() => chooseTab(t)} onkeydown={(e) => tabKey(e, t)}>{TAB_LABELS[t]}</button>
      {/each}
    </div>

    <div class={['content', wide && 'wide']}>
      <div class="tabpanel" id="commit-panel" role="tabpanel" aria-labelledby="commit-tab-{tab}" tabindex="-1">
        {#if tab === 'message'}
          {#if c.body}
            <div class="message-tools">
              <button class="btn sm quiet raw-toggle" aria-pressed={raw} onclick={toggleRaw} title={raw ? 'Show the message rendered as markdown' : 'Show the message as plain text'}>{raw ? 'Raw' : 'Markdown'}</button>
            </div>
            <div class="message">
              {#if raw}<p class="body">{reflow(c.body)}</p>{:else}<Lazy load={markdown} text={c.body} {linker} onLinkMenu={linkMenu} />{/if}
            </div>
          {:else}
            <p class="muted">No description.</p>
          {/if}
        {:else if tab === 'files'}
          {@render fileList()}
        {:else if tab === 'trailers'}
          <div class="message-tools">
            <button class="btn sm quiet raw-toggle" aria-pressed={raw} onclick={toggleRaw} title={raw ? 'Show the trailers grouped by purpose' : 'Show the trailers as written in the message'}>{raw ? 'Raw' : 'Grouped'}</button>
          </div>
          {#if raw}
            <dl class="trailers as-written" aria-label="Trailers">
              {#each c.trailers as t, i (i)}
                <dt class="meta">{t.key}</dt>
                <dd class={['trailer', isPicked(t.key, t.value) && 'picked', helpTrailer(info?.help, t.key, t.value) && 'helped']} title={isPicked(t.key, t.value) ? PICKED : undefined}>{@render trailerValue(t.key, t.value)}</dd>
              {/each}
            </dl>
          {:else}
            {const g = $derived(groupTrailers(c.trailers))}
            {#if g.related.length}{@render trailerSection('Related', g.related)}{/if}
            {#if g.people.length || g.cc.length}
              <section class="trailer-section">
                <h3>People</h3>
                <dl class="trailers">
                  {#each g.people as row (row.key)}
                    <dt class="meta">{row.label}{@render pinFor(row.key)}</dt>
                    <dd class="trailer-values">
                      {#each row.values as v, i (i)}<span class={['trailer', isPicked(row.key, v) && 'picked', helpTrailer(info?.help, row.key, v) && 'helped']} title={isPicked(row.key, v) ? PICKED : undefined}>{@render trailerValue(row.key, v)}</span>{/each}
                    </dd>
                  {/each}
                  {#if g.cc.length}
                    <dt class="meta">Cc{@render pinFor('Cc')}</dt>
                    <dd class="trailer-values">
                      {#each ccOpen ? g.cc : g.cc.slice(0, CC_SHOWN) as v, i (i)}<span class={['trailer', isPicked('Cc', v) && 'picked', helpTrailer(info?.help, 'Cc', v) && 'helped']} title={isPicked('Cc', v) ? PICKED : undefined}>{@render trailerValue('Cc', v)}</span>{/each}
                      {#if g.cc.length > CC_SHOWN}
                        <button class="btn sm text" aria-expanded={ccOpen} onclick={() => (ccOpen = !ccOpen)}>{ccOpen ? 'Show fewer' : `+ ${g.cc.length - CC_SHOWN} more`}</button>
                      {/if}
                    </dd>
                  {/if}
                </dl>
              </section>
            {/if}
            {#if g.other.length}{@render trailerSection('Other', g.other)}{/if}
          {/if}
        {:else}
          <dl class="details">
            <dt class="meta">Author</dt>
            <dd>
              {author.name}
              <span class="email" title={author.email}>{author.email}</span>
              {#if authorSays}<span class="says">The commit says <span class="as-said" title={authorSays}>{authorSays}</span></span>{/if}
              <span class="when">{formatTime(c.author.time)}</span>
            </dd>
            {#if committer.name !== author.name || c.committer.time !== c.author.time}
              <dt class="meta">Committer</dt>
              <dd>
                {committer.name}
                {#if committerSays}<span class="says">The commit says <span class="as-said" title={committerSays}>{committerSays}</span></span>{/if}
                <span class="when">{formatTime(c.committer.time)}</span>
              </dd>
            {/if}
            <dt class="meta">Describe</dt>
            <dd class="described">
              {#if describeFailed}
                <span class="muted">Couldn’t read the tags.</span>
              {:else if !described}
                <span class="muted">Looking…</span>
              {:else}
                {#if described.name}
                  <span class="tag-line"
                    ><code>{described.name}</code><button class="btn sm quiet icon" aria-label="Copy {described.name}" title="Copy" onclick={() => copyTag(described!.name)}
                      ><Icon name={copiedTag === described.name ? 'check' : 'copy'} size={13} /></button
                    ></span
                  >
                {/if}
                <span class="says">{afterSaid(described)}</span>
              {/if}
            </dd>
            <dt class="meta">First in</dt>
            <dd class="described">
              {#if describeFailed}
                <span class="muted">Couldn’t read the tags.</span>
              {:else if !described}
                <span class="muted">Looking…</span>
              {:else if described.firstIn}
                <span class="tag-line"
                  ><code>{described.firstIn}</code><button class="btn sm quiet icon" aria-label="Copy {described.firstIn}" title="Copy" onclick={() => copyTag(described!.firstIn)}
                    ><Icon name={copiedTag === described.firstIn ? 'check' : 'copy'} size={13} /></button
                  ></span
                >
                {#if described.contains !== described.firstIn}<span class="says" title="git describe --contains">git names it {described.contains}</span>{/if}
              {:else}
                <span class="muted">{firstInSaid(described)}</span>
              {/if}
            </dd>
            <dt class="meta">Notes</dt>
            <dd class="notes" bind:this={notesEl}>
              {#if notesError}<p class="muted" role="alert">Couldn't read notes: {notesError}</p>{/if}
              {#each notes as n (n.ref)}
                {#if !(n.ref === DEFAULT_NOTES && noteDraft !== null)}
                  <div class="note">
                    {#if n.ref !== DEFAULT_NOTES}<span class="meta note-ref">{n.ref.replace(/^refs\/notes\//, '')}</span>{/if}
                    <!-- A note is prose about the commit, as its message is: it's rendered as
                         markdown the same way, with web addresses and the repository's smart
                         links as links, and it follows the message's Raw switch. A note is often
                         a line or two, so a single line break in one stays a line break. -->
                    {#if raw}
                      <p class="as-written">{#each linker.parts(n.text, 'message') as part, k (k)}{#if part.href}<a href={part.href} title={linkTitle(part)} class={[part.rule && 'smart']} onclick={(e) => openLink(e, part.href!)} oncontextmenu={(e) => linkMenu(e, part)}>{part.text}</a>{:else}{part.text}{/if}{/each}</p>
                    {:else}
                      <div class="rendered"><Lazy load={markdown} text={n.text} {linker} onLinkMenu={linkMenu} breaks /></div>
                    {/if}
                  </div>
                {/if}
              {/each}
              {#if noteDraft !== null}
                <textarea bind:value={noteDraft} rows="3" aria-label="Note" disabled={noteBusy}></textarea>
                <span class="note-actions">
                  <button class="btn sm secondary" disabled={noteBusy} onclick={() => saveNote(noteDraft ?? '')}>Save note</button>
                  <button class="btn sm quiet" disabled={noteBusy} onclick={() => (noteDraft = null)}>Cancel</button>
                </span>
              {:else}
                <span class="note-actions">
                  <button class="btn sm quiet" onclick={() => (noteDraft = ownNote?.text ?? '')}><Icon name={ownNote ? 'edit' : 'plus'} size={13} />{ownNote ? 'Edit note' : 'Add note'}</button>
                  {#if ownNote}<button class="btn sm quiet" disabled={noteBusy} onclick={() => saveNote('')}><Icon name="trash" size={13} />Remove</button>{/if}
                </span>
              {/if}
            </dd>
            <dt class="meta">Signature</dt>
            {#if info.commit.signed}
              <dd class="sig sig-{sig?.status ?? 'pending'}">
                {#if !sig}
                  Checking…
                {:else}
                  <Icon name={sig.status === 'good' ? 'check' : 'warning'} size={14} />
                  {SIG_TEXT[sig.status] ?? 'Unsigned'}{sig.format ? ` · ${sig.format.toUpperCase()}` : ''}
                  {#if sig.signer}<span class="email" title={sig.signer}>{sig.signer}</span>{/if}
                  {#if sig.key}<span class="key-id" title="Key">{sig.key}</span>{/if}
                {/if}
              </dd>
            {:else}
              <dd class="muted">Not signed</dd>
            {/if}
            {#if info.help.length}
              <!-- What the commit says about an AI tool's help (#1367): one line a tool, where
                   it was read, and what that can't tell. The trailer stays in the trailers. -->
              <dt class="meta">Help</dt>
              <dd class="help">
                {#each info.help as h, i (i)}
                  <span class="help-line"
                    ><Icon name="help" size={14} /><span class="help-name">{h.name}</span>{#if h.maker}<span class="help-maker">by {h.maker}</span>{/if}<span class="says">{helpSource(h)}</span></span
                  >
                {/each}
                <span class="says help-caveat">{HELP_PANEL_CAVEAT}</span>
              </dd>
            {/if}
            <dt class="meta">Commit</dt>
            <dd><code>{c.id}</code></dd>
            {#if c.parents.length}
              <dt class="meta">{c.parents.length > 1 ? 'Parents' : 'Parent'}</dt>
              <dd class="parents">{c.parents.map((p) => p.slice(0, 10)).join(' ')}</dd>
            {/if}
          </dl>
        {/if}
      </div>
      {#if wide}
        <div class="side-files">{@render fileList()}</div>
      {/if}
    </div>
  {/if}
</aside>

<style>
  .panel {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    border-left: 1px solid var(--paper-edge);
    background: var(--paper);
    overflow: hidden;
  }

  .who {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 8px;
    font-size: calc(14px * var(--ui-scale));
  }

  /* What the commit itself has, when the mailmap shows someone else. */
  .says {
    display: block;
    margin: 0;
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink-mute);
  }

  /* A tag name with its copy button (#940). */
  .tag-line {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  /* The name and address stay together: on the line after the words when they don't fit
     beside them, and cut short, with the whole of it in the tooltip, when a line can't
     hold them either. */
  .as-said {
    display: inline-block;
    max-width: 100%;
    overflow: hidden;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    text-overflow: ellipsis;
    white-space: nowrap;
    vertical-align: bottom;
    user-select: text;
  }

  .author {
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    color: var(--ink);
    text-align: left;
  }

  .author:hover:not(:disabled) {
    background: none;
    color: var(--link);
  }

  .ids {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
    margin-top: 8px;
  }

  .spacer {
    flex: 1;
  }

  .sha {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
  }

  .sig-mark {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
  }

  .sig-mark.sig-good {
    color: var(--success);
  }

  .sig-mark:not(.sig-good) {
    color: var(--warning);
  }

  /* Plain headings, under one torn rose bar, like the repository tabs above. */
  .tabs {
    position: relative;
    flex: none;
    display: flex;
    gap: 2px;
    padding: 0 12px;
    border-bottom: 1px solid var(--paper-edge);
  }

  .tab {
    position: relative;
    padding: 8px 10px 9px;
    border: 0;
    border-radius: 0;
    background: none;
    font-size: calc(14px * var(--ui-scale));
    color: var(--ink-soft);
    white-space: nowrap;
  }

  .tab:hover:not(:disabled) {
    background: none;
    color: var(--ink);
  }

  .tab.active {
    color: var(--ink);
    font-weight: 500;
  }

  .tab.active::after {
    content: '';
    position: absolute;
    left: 6px;
    right: 6px;
    bottom: 1px;
    height: 3px;
    border-radius: 45% 55% 50% 50% / 55% 45%;
    background: var(--link);
  }

  .content {
    flex: 1;
    min-height: 0;
    display: flex;
  }

  .tabpanel {
    flex: 1;
    min-width: 0;
    box-sizing: border-box;
    padding: 12px 20px 16px;
    overflow-y: auto;
    outline: none;
  }

  .content.wide .tabpanel {
    flex: 3;
  }

  .side-files {
    flex: 2;
    min-width: 0;
    box-sizing: border-box;
    padding-top: 12px;
    border-left: 1px solid var(--paper-edge);
    overflow-y: auto;
  }

  .trailer-section {
    margin-bottom: 12px;
    padding-bottom: 12px;
    border-bottom: 1px dashed var(--hairline);
  }

  .trailer-section:last-child {
    margin-bottom: 0;
    border-bottom: 0;
  }

  h3 {
    margin: 0 0 6px;
    font-size: calc(14px * var(--ui-scale));
    font-weight: 500;
    color: var(--ink-soft);
  }

  /* The pin beside a trailer's key: quiet until its row is pointed at, or it's on. */
  .pin {
    display: inline-grid;
    place-items: center;
    width: 18px;
    height: 18px;
    margin-left: 4px;
    padding: 0;
    border: 0;
    border-radius: var(--r-sm);
    background: none;
    color: var(--ink-mute);
    vertical-align: -3px;
    opacity: 0.35;
    cursor: pointer;
  }

  .pin:hover,
  .pin:focus-visible,
  .pin.on {
    opacity: 1;
  }

  .pin.on {
    color: var(--link);
  }

  /* A trailer the smart filter picked: washed as the filter's chip is. */
  /* A trailer a tool was read from (#1367): plum, the help mark's colour. */
  .trailer.helped {
    margin-left: -5px;
    padding: 0 5px;
    border-radius: var(--r-sm);
    background: color-mix(in srgb, var(--accent-b) 18%, transparent);
  }

  .help-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 6px;
    color: var(--ink);
  }

  .help-line :global(svg) {
    color: var(--accent-b);
  }

  .help-line .says {
    flex-basis: 100%;
    padding-left: calc(14px + 6px);
  }

  .help-maker {
    color: var(--ink-mute);
  }

  .help-caveat {
    margin-top: 4px;
  }

  .trailer.picked {
    margin-left: -5px;
    padding: 0 5px;
    border-radius: var(--r-sm);
    background: var(--selected);
  }

  .trailer-values {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
  }

  .message-tools {
    display: flex;
    justify-content: flex-end;
    margin-bottom: 4px;
  }

  .files-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    margin: 0 0 6px;
  }

  .side-files .files-head,
  .side-files .files {
    margin-left: 20px;
    margin-right: 12px;
  }

  .edge-note {
    font-family: var(--font-hand);
    font-size: calc(18px * var(--motif-hand-scale) * var(--ui-scale));
    line-height: 1;
    color: var(--ink-mute);
    padding: 0 4px;
  }

  .counts-note {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin: 0 0 8px;
    font-size: calc(12.5px * var(--ui-scale));
    line-height: 1.45;
    color: var(--ink-mute);
  }

  .merge-note {
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink-mute);
  }

  /* The files where a history search's text changed, ahead of the whole list: the same rows,
     with what each did with the text where the counts of lines go. */
  .found-text {
    font-family: var(--font-mono);
    text-transform: none;
    letter-spacing: 0;
    color: var(--ink);
  }

  .changed-here {
    list-style: none;
    margin: 0 0 12px;
    padding: 0;
  }

  .side-files .changed-here {
    margin-left: 20px;
    margin-right: 12px;
  }

  .changed-here button {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 28px;
    padding: 2px 4px;
    border: 0;
    border-radius: var(--r-sm);
    background: none;
    text-align: left;
  }

  .changed-here button:hover:not(:disabled) {
    background: var(--wash-hover);
  }

  .changed-here button.active {
    background: var(--selected);
  }

  .change {
    margin-left: auto;
    padding: 0 6px;
    border-radius: var(--r-sm);
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    white-space: nowrap;
  }

  .change.plus {
    background: color-mix(in srgb, var(--success) 14%, transparent);
    color: var(--success);
  }

  .change.minus {
    background: color-mix(in srgb, var(--danger) 14%, transparent);
    color: var(--danger);
  }

  .change.even {
    border: 1px solid var(--paper-edge);
    color: var(--ink-mute);
  }

  .file-tools {
    margin-bottom: 6px;
  }

  .side-files .file-tools {
    margin-left: 20px;
    margin-right: 12px;
  }

  /* The list places each row itself, at the height the row was given: see ListWindow. */
  .files li {
    position: absolute;
    left: 0;
    right: 0;
    box-sizing: border-box;
    padding-left: calc(var(--depth, 0) * 14px);
  }

  button.folder {
    display: flex;
    align-items: center;
    gap: 3px;
    width: 100%;
    margin-top: 2px;
    padding: 2px 0;
    border: 0;
    background: none;
    text-align: left;
  }

  button.folder :global(svg) {
    flex: none;
    transition: transform var(--dur-quick);
  }

  button.folder[aria-expanded='true'] :global(svg) {
    transform: rotate(90deg);
  }

  button.folder:hover:not(:disabled) {
    background: none;
    color: var(--ink);
  }

  .folder {
    margin-top: 8px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-mute);
  }

  .files ul {
    position: relative;
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .files li button {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 28px;
    padding: 2px 4px;
    border: 0;
    border-radius: var(--r-sm);
    background: none;
    text-align: left;
  }

  .files li button:hover:not(:disabled) {
    background: var(--wash-hover);
  }

  .files li button.active {
    background: var(--selected);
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

  .s-deleted {
    color: var(--danger);
  }

  .s-renamed {
    color: var(--accent-a);
  }

  .file {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-family: var(--font-mono);
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink);
  }

  .from {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-mute);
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

  .fmt-only.hidden {
    font-style: italic;
    border-color: transparent;
  }

  .added,
  .deleted,
  .binary {
    flex: none;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
  }

  .added {
    margin-left: auto;
    color: var(--success);
  }

  .from + .added {
    margin-left: 0;
  }

  .deleted {
    color: var(--danger);
  }

  .binary {
    margin-left: auto;
    color: var(--ink-mute);
  }

  /* One watercolour blob behind the title: decoration only. */
  .blob {
    position: absolute;
    top: -50px;
    right: -40px;
    width: 220px;
    height: 170px;
    border-radius: 45% 55% 50% 50% / 55% 45%;
    background: var(--decor-1);
    filter: blur(60px);
    opacity: calc(0.16 * var(--motif-splash));
    pointer-events: none;
  }

  :global([data-theme='dark']) .blob {
    opacity: calc(0.12 * var(--motif-splash));
  }

  header {
    position: relative;
    flex: none;
    padding: 16px 16px 10px 20px;
  }

  h2 {
    margin: 0 0 6px;
    font-size: calc(19px * var(--ui-scale));
    font-weight: 500;
    line-height: 1.25;
    letter-spacing: -0.015em;
    overflow-wrap: anywhere;
    font-variation-settings:
      'SOFT' 50,
      'WONK' 1;
  }

  .body {
    margin: 0 0 12px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-size: calc(15px * var(--ui-scale));
    line-height: 1.6;
    color: var(--ink-soft);
  }

  dl {
    display: grid;
    grid-template-columns: 70px minmax(0, 1fr);
    gap: 8px 12px;
    align-items: baseline;
    margin: 12px 0 8px;
  }

  dd {
    margin: 0;
    overflow-wrap: anywhere;
    font-size: calc(14px * var(--ui-scale));
  }

  .refs {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 8px;
  }

  .message {
    margin: 0 0 12px;
  }

  .message .body {
    margin: 0;
  }

  /* A quiet switch above the message's top right corner. */
  /* The kicker and the message toggle share a row above the subject, so a long subject
     can't cover the toggle. */
  .head-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .raw-toggle {
    min-width: 0;
    flex-shrink: 0;
  }

  .notes .note .as-written {
    margin: 0 0 6px;
    white-space: pre-wrap;
  }

  .notes .note .rendered {
    margin: 0 0 6px;
  }

  .note-ref {
    display: block;
  }

  .notes textarea {
    width: 100%;
    font: inherit;
    font-size: calc(14px * var(--ui-scale));
  }

  .note-actions {
    display: flex;
    gap: 4px;
    margin-left: -12px;
  }

  .sig :global(svg) {
    vertical-align: -2px;
  }

  .sig-good {
    color: var(--success);
  }

  .sig-bad,
  .sig-revoked {
    color: var(--danger);
  }

  .sig-unknown,
  .sig-expired {
    color: var(--warning);
  }

  .sig-pending {
    color: var(--ink-mute);
  }

  .key-id {
    display: block;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-mute);
    overflow-wrap: anywhere;
  }

  /* Trailers read as a short record under the message: key, then person or value. */
  dl.trailers {
    grid-template-columns: max-content minmax(0, 1fr);
    margin: 0 0 12px;
    padding-top: 10px;
    border-top: 1px dotted var(--paper-edge);
  }

  .trailers dt {
    max-width: 150px;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* The find button shows on hover or focus, so the record stays quiet. */
  .trailer {
    position: relative;
    padding-right: 24px;
  }

  .find {
    position: absolute;
    top: 0;
    right: 0;
    display: inline-flex;
    padding: 3px;
    background: none;
    border: none;
    border-radius: var(--r-sm);
    color: var(--ink-mute);
    opacity: 0;
  }

  .trailer:hover .find,
  .find:focus-visible {
    opacity: 1;
  }

  .find:hover:not(:disabled) {
    background: var(--wash-hover);
    color: var(--link);
  }

  .trailers a {
    color: var(--link);
  }

  .trailers a:hover {
    color: var(--link-hover);
  }

  .email {
    display: block;
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink-mute);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .when {
    display: block;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-mute);
  }

  code {
    padding: 1px 4px;
    border-radius: var(--r-sm);
    background: var(--paper-warm);
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--accent-b);
    overflow-wrap: anywhere;
  }

  .parents {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--accent-b);
  }

  .note {
    margin: 0 0 8px;
    font-size: calc(13px * var(--ui-scale));
    font-style: italic;
    color: var(--ink-mute);
  }

  .files-head {
    position: relative;
    display: flex;
    gap: 10px;
    align-items: baseline;
    margin: 12px 20px 0;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--paper-edge);
  }

  .label {
    color: var(--ink-soft);
  }

  .files {
    list-style: none;
    margin: 0 8px;
    padding: 0;
  }

  .files li {
    border-bottom: 1px dotted var(--paper-edge);
  }

  .files button {
    display: grid;
    grid-template-columns: 78px minmax(0, 1fr);
    align-items: baseline;
    gap: 10px;
    width: 100%;
    padding: 7px 12px;
    background: none;
    border: none;
    border-radius: var(--r-sm);
    text-align: left;
    transition:
      background-color var(--dur-base),
      transform var(--dur-base) var(--ease-ink);
  }

  .files button:hover:not(:disabled) {
    background: var(--wash-hover);
    transform: translateX(3px);
  }

  .files button.active {
    background: var(--selected);
  }

  .status {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .s-A {
    color: var(--success);
  }

  .s-D {
    color: var(--danger);
  }

  .s-M,
  .s-T {
    color: var(--accent-c);
  }

  .s-R,
  .s-C {
    color: var(--accent-a);
  }

  .file {
    font-family: var(--font-mono);
    font-size: calc(13px * var(--ui-scale));
    overflow-wrap: anywhere;
  }

  .muted {
    color: var(--ink-mute);
  }

  .pad {
    padding: 16px 20px;
    font-style: italic;
  }

  /* Less motion: the system asks for it, or the theme is High Contrast (data-less-motion, #1163). */
  :global(:root[data-less-motion]) .files button {
    transition: none;
  }

  :global(:root[data-less-motion]) .files button:hover:not(:disabled) {
    transform: none;
  }
</style>
