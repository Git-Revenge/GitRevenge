<script lang="ts" module>
  import type { FindOptions } from '../find/find'

  /** What to compare. Opened from the commit panel or the working tree panel. */
  export interface DiffTarget {
    /** 'conflict' opens the conflict tool instead of a diff; 'found' a file Find in files found
     * something in, whole (#980). 'compare' is one commit's file against another's (#1019). */
    mode: 'commit' | 'compare' | 'staged' | 'unstaged' | 'conflict' | 'history' | 'blame' | 'found'
    file: string
    oldPath?: string
    /** The commit, or for 'compare' the two as "FROM..TO" (FROM "" is nothing: every line is
     * new). */
    commit?: string
    /** The line to open at (1-based): a found line, or a blame's line. */
    line?: number
    /** The search that found it, for its matches to be marked. */
    find?: FindOptions
    /** For 'blame' carried on from before a rename: the file's name today, which a version
     * restored from it is written under (#1082). */
    writeAs?: string
  }
</script>

<script lang="ts">
  import Loading from '../ui/Loading.svelte'
  import { newSideCommit, ofCommits } from './target'
  import { FileData, FileDiff, FileImage, SetStagedContent, SetWorkTreeContent } from '../../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
  import type * as app from '../../../bindings/github.com/git-revenge/gitrevenge/internal/app/models.js'
  import { prefs } from '../prefs.svelte'
  import { stops as stopsOf } from './blocks'
  import { charsetChip, endingsChip, onlyEndingsDetail, onlyEndingsNote } from './textForm'
  import { formatShortcut, provideCommands } from '../commands.svelte'
  import { session } from '../session.svelte'
  import { showDiscarded } from '../toasts.svelte'
  import Icon from '../ui/Icon.svelte'
  import { diffTools, openInDiffTool, toolTarget } from '../difftool.svelte'
  import { editorLabel, openInEditor, showInFileManager, SHOW_IN } from '../outside'
  import FileView from './FileView.svelte'
  import ImageDiff from './ImageDiff.svelte'
  import MoveCompare from './MoveCompare.svelte'
  import NotDownloaded from './NotDownloaded.svelte'
  import SubmoduleMoves from './SubmoduleMoves.svelte'
  import { openSubmodule, submoduleChange } from '../submodule'
  import { previewerFor } from './previews/registry'
  import SplitDiff from './SplitDiff.svelte'
  import UnifiedDiff, { type Actions } from './UnifiedDiff.svelte'
  import { toggleWrap, wrap, wrapCommand } from './wrap.svelte'

  let {
    path,
    target,
    onClose,
    onOpen,
    onWrote,
    onSpent,
  }: {
    path: string
    target: DiffTarget
    onClose: () => void
    /** Opens another view of the same file (history or blame). */
    onOpen?: (t: DiffTarget) => void
    /** Told when a hunk or lines were staged, unstaged or discarded here, for the list of
     * changes to read them at once rather than when the watcher reports them (#1231). */
    onWrote?: () => void
    /** Told when that left nothing of the file on this side, to move on to the next (#1231). */
    onSpent?: () => void
  } = $props()
  /** The diff tool git difftool opens here, or null: Open in it shows only with one (#939). */
  let tool = $derived(diffTools.of(path))

  provideCommands(() =>
    contents?.kind === 'text'
      ? [
          wrapCommand(),
          ...(layout !== 'file' && stops.length
            ? [
                { id: 'diff.nextChange', group: 'View', title: 'Next change', keywords: 'diff hunk', shortcut: 'F7', run: () => step(1) },
                { id: 'diff.prevChange', group: 'View', title: 'Previous change', keywords: 'diff hunk', shortcut: 'Shift+F7', run: () => step(-1) },
              ]
            : []),
        ]
      : [],
  )

  type Layout = 'unified' | 'split' | 'file'
  const LAYOUT_KEY = 'gitrevenge.diffLayout'
  function savedLayout(): Layout {
    try {
      const l = localStorage.getItem(LAYOUT_KEY)
      return l === 'split' || l === 'file' ? l : 'unified'
    } catch {
      return 'unified'
    }
  }
  let layout = $state<Layout>(savedLayout())
  function setLayout(l: Layout) {
    layout = l
    try {
      localStorage.setItem(LAYOUT_KEY, l)
    } catch {
      // Storage unavailable; the choice lasts for this session only.
    }
  }

  // In File mode a file with a previewer shows rendered by default; Raw shows its source.
  const RENDER_KEY = 'gitrevenge.renderPreviews'
  // Stands in for a picture a partial clone hasn't downloaded (#1010). An image can't read the
  // theme, so its grey reads on both papers.
  const NOT_DOWNLOADED =
    'data:image/svg+xml,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="220" height="56" viewBox="0 0 220 56"><rect x="1" y="1" width="218" height="54" rx="6" fill="none" stroke="#8c8378" stroke-dasharray="4 3"/><text x="110" y="33" font-family="sans-serif" font-size="13" fill="#8c8378" text-anchor="middle">Picture not downloaded</text></svg>',
    )
  let rendered = $state(readRendered())
  function readRendered(): boolean {
    try {
      return localStorage.getItem(RENDER_KEY) !== 'off'
    } catch {
      return true
    }
  }
  function setRendered(on: boolean) {
    rendered = on
    try {
      localStorage.setItem(RENDER_KEY, on ? 'on' : 'off')
    } catch {
      // Storage unavailable; the choice lasts for this session only.
    }
  }
  let previewer = $derived(previewerFor(target.file))

  // Pictures a rendered preview shows from other files (#1010): in a partial clone some may
  // never have been downloaded. Each shows as not downloaded, and they come in one download,
  // shown above the preview, gathered for a moment so a document's pictures go together.
  let pictures = $state<string[]>([])
  let picturesIn = $state(0)
  let pictureWait: ReturnType<typeof setTimeout> | undefined
  // Gathered here, not shown as they come: pictures is set once they've stopped arriving.
  let wanted: string[] = []
  $effect(() => {
    void target.file
    void target.commit
    void target.mode
    wanted = []
    clearTimeout(pictureWait)
    pictures = []
  })

  /** Loads another file in the repository at the version shown, for a rendered preview. */
  const loadImage = async (file: string) => {
    const img = await FileImage(path, target.mode, target.commit ?? '', file)
    if (!img?.missing?.length) return img?.url ?? ''
    for (const id of img.missing) if (!wanted.includes(id)) wanted.push(id)
    clearTimeout(pictureWait)
    pictureWait = setTimeout(() => (pictures = [...wanted]), 150)
    return NOT_DOWNLOADED
  }
  function picturesDownloaded() {
    wanted = []
    pictures = []
    picturesIn += 1
  }
  const openRelated = (file: string) => onOpen?.({ mode: target.mode, file, commit: target.commit })
  /** This file's bytes at the version shown (or its last version when deleted). */
  const loadData = () =>
    contents?.new.exists === false && ofCommits(target.mode)
      ? Promise.resolve('')
      : FileData(path, target.mode, target.commit ?? '', target.file)

  let loaded = $state<app.FileDiff | null>(null)
  let contents = $derived(loaded?.contents ?? null)
  let diff = $derived(loaded?.diff ?? null)
  let force = $state(false)
  /** Counts downloads a partial clone finished for this view (#1003), so it loads again. */
  let downloaded = $state(0)
  /** A submodule's diff found it isn't checked out here (#1240): nothing to open as a tab. */
  let submoduleNotHere = $state(false)

  // Code or lines, and whether formatting hides, start as Settings says; the switches here
  // change this view only.
  let readAs = $derived<'code' | 'lines'>(prefs.diffCode ? 'code' : 'lines')
  let hide = $derived(prefs.diffHideFormatting)
  /** "Read it as code anyway": no time limit, for this file. */
  let anyway = $state(false)
  /** A second, patient read is under way, for a file that missed the quick one. */
  let reading = $state(false)
  /** The patient read missed too. */
  let slow = $state(false)
  let generation = 0
  /**
   * A write here, waiting for the first reload begun after it to land and say whether anything
   * of the file is left on this side (#1231). The lists wait for git status, which every view's
   * reads on the same change slow down, so this tells sooner.
   */
  let afterWrite: { target: DiffTarget; gen: number } | null = null

  async function load() {
    const t = target as DiffTarget | null
    // A write that finishes after the diff has closed lands here with nothing left to show.
    if (!t) return
    const gen = ++generation
    const read = readAs === 'lines' ? 'lines' : anyway ? 'anyway' : 'code'
    const args = [path, t.mode, t.commit ?? '', t.file, t.oldPath ?? '', force] as const
    const res = await session.run(() => FileDiff(...args, read))
    if (!res || t !== target) return
    // Whichever reload begun after a write lands first knows, even one a newer reload overtook.
    if (afterWrite?.target === t && gen > afterWrite.gen) {
      afterWrite = null
      const c = res.contents
      if (c?.kind === 'text' && c.old.exists === c.new.exists && c.old.text === c.new.text) onSpent?.()
    }
    if (t !== target || gen !== generation) return
    loaded = res
    reading = false
    slow = false
    toFirstChange(t)
    // Lines first; the code follows when a longer read finishes (ADR 0015). A read that didn't
    // start, while earlier ones that ran long finish, gets the second try too (#1310).
    if (read === 'code' && res.diff?.engine === 'lines' && retried(res.diff.fallback)) {
      reading = true
      try {
        const better = await FileDiff(...args, 'patient')
        if (gen !== generation || t !== target) return
        if (better.diff?.engine === 'code') {
          loaded = better
          // The split view draws itself again for the code, from the top. If the person
          // hasn't moved yet, go back to the first change, which is still the current one.
          if (landed && stops.length) jump++
        } else slow = true
      } catch {
        if (gen === generation) slow = true
      } finally {
        if (gen === generation) reading = false
      }
    }
  }

  // Reload when the target changes, when the repo changes on disk (for work tree diffs), and
  // when the diff settings change.
  $effect(() => {
    void target
    void force
    void downloaded
    void readAs
    void anyway
    void prefs.diffAlgorithm
    void prefs.diffMoves
    if (!ofCommits(target.mode)) void session.revision[path]
    void load()
  })

  /** Formatting hides only where nothing is staged: staging shows what will be written. */
  let stages = $derived(!ofCommits(target.mode))
  let hiding = $derived(hide && !stages && diff?.engine === 'code')

  /** How the file is stored, as the header says it (#1239): its line endings and encoding. */
  let form = $derived(contents ? { endings: endingsChip(contents, target.mode), charset: charsetChip(contents, target.mode) } : null)
  /** "Show every line" was pressed where only the line endings changed. */
  let everyLine = $state(false)
  /** Only the line endings changed: one line says so, in place of a diff of every line. */
  let endingsOnly = $derived(contents?.kind === 'text' && !!contents.onlyEndings && !everyLine)

  // The changes to step through. Opening another file starts again from none.
  let stops = $derived(diff && !endingsOnly ? stopsOf(diff, hiding) : [])
  let current = $state(-1)
  let jump = $state(0)
  /** The line Open in editor opens at (#1236): the change in view, or the first, when the new side
   * is the file on disk, as it is for unstaged changes. Other versions' lines may not be there. */
  let editorLine = $derived.by(() => {
    if (target.mode !== 'unstaged') return 0
    const s = stops[current] ?? stops[0]
    return s ? s.newStart + 1 : 0
  })
  // A diff opens at its first change, the one F7 goes to, not at line 1 (#1172). The split
  // view shows the whole file, so the change can be far down. That happens once for each file
  // opened, the first time it has a change to go to. A reload, such as a save in the working
  // tree, leaves the place alone.
  let openedAt: DiffTarget | null = null
  /** Still at the first change, where opening put it: nothing stepped, picked or scrolled since. */
  let landed = false
  function toFirstChange(t: DiffTarget) {
    if (openedAt === t || !stops.length) return
    openedAt = t
    landed = true
    current = 0
    jump++
  }
  $effect(() => {
    void target
    current = -1
    landed = false
  })
  $effect(() => {
    // A reload with fewer changes keeps the place in range.
    if (current >= stops.length) current = stops.length - 1
  })
  function step(by: 1 | -1) {
    if (!stops.length) return
    landed = false
    current = current < 0 ? (by > 0 ? 0 : stops.length - 1) : (current + by + stops.length) % stops.length
    jump++
  }

  /** Reads a stop, as clicking a move's note does: it scrolls to it. A click in a change in
   * the split view picks it where it is (#1233). */
  function pick(i: number, scroll = true) {
    landed = false
    current = i
    if (scroll) jump++
  }

  // Anything the person does in the view (wheel, a press, a key) means they've moved on.
  let body = $state<HTMLDivElement>()
  $effect(() => {
    const el = body
    if (!el) return
    const moved = () => (landed = false)
    const kinds = ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const
    for (const k of kinds) el.addEventListener(k, moved, { passive: true })
    return () => {
      for (const k of kinds) el.removeEventListener(k, moved)
    }
  })

  /** The changed move open against where it came from, by its index, or -1. */
  let comparing = $state(-1)
  $effect(() => {
    void target
    comparing = -1
  })

  /** What the two sides are, for the split view's heads. */
  let labels = $derived.by(() => {
    const short = (target.commit ?? '').slice(0, 7)
    if (target.mode === 'staged') return { before: 'Before · HEAD', after: 'After · staged' }
    if (target.mode === 'unstaged') return { before: 'Before · staged', after: 'After · working tree' }
    return { before: `Before · ${short}^`, after: `After · ${short}` }
  })

  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

  // Reset per-file state when switching files.
  $effect(() => {
    void target
    force = false
    anyway = false
    everyLine = false
  })

  /** What the summary says, read as code: changes, renames, moves and formatting. */
  let code = $derived.by(() => {
    if (!diff || diff.engine !== 'code') return null
    const all = stopsOf(diff)
    return {
      changes: all.filter((s) => s.kind === 'change' || s.kind === 'add' || s.kind === 'del').length,
      formatting: all.filter((s) => s.kind === 'format').length,
      renames: diff.renames ?? [],
    }
  })

  /** Whether a read that fell back for this reason is worth another try, with longer. */
  function retried(fallback: string | undefined): boolean {
    return fallback === 'time' || fallback === 'busy'
  }

  /** Why a file in a language read as code shows lines, in one quiet line. */
  let fallbackNote = $derived.by(() => {
    if (!diff?.language || readAs === 'lines' || reading) return ''
    const lang = diff.language
    if (diff.engine === 'code') return diff.unparsed ? `Part of this file doesn’t parse as ${lang}; the rest is read as code.` : ''
    switch (diff.fallback) {
      case 'size':
        return 'Shown as lines: the file is over 1 MB.'
      case 'time':
        if (anyway) return `Shown as lines: reading it as ${lang} stopped.`
        return slow ? `Shown as lines: reading it as ${lang} took longer than 3 seconds.` : ''
      case 'busy':
        return slow || anyway ? `Shown as lines: earlier files that took too long are still being read, so this one wasn’t read as ${lang}.` : ''
      case 'memory':
        return `Shown as lines: reading it as ${lang} needed more memory than a diff should.`
      case 'errors':
        return `Shown as lines: more than a quarter of it doesn’t parse as ${lang}.`
      case 'tokens':
        return 'Shown as lines: it’s too long to compare token by token.'
      case 'nesting':
        return `Shown as lines: its brackets nest deeper than anything read as ${lang}.`
    }
    return ''
  })

  /** The engine chip: read as code, being read, or lines. */
  let engine = $derived.by(() => {
    if (!diff) return null
    if (reading) return { label: `Reading as ${diff.language}`, kind: 'reading', title: 'Shown as lines while it’s read as code' }
    if (diff.engine === 'code') return { label: `Read as ${diff.language}`, kind: 'code', title: `Parsed as ${diff.language}, so changes are counted by token` }
    const title = !diff.language
      ? 'Compared line by line: the app doesn’t read this kind of file as code'
      : readAs === 'lines'
        ? 'Compared line by line, as git does'
        : 'Compared line by line'
    return { label: 'Lines', kind: 'lines', title }
  })

  let actions = $derived.by((): Actions => {
    const file = target.file
    const shownOld = contents?.old.text ?? ''
    const shownNew = contents?.new.text ?? ''
    // A file that isn't UTF-8 came a character per byte, and goes back the same way (#1221).
    const encoding = contents?.encoding ?? ''
    // A file whose lines don't end as git checks it out had the staged side shown with the
    // file's own line endings, which the check before staging needs to know (#1223).
    const endings = contents?.endings ?? ''
    // After any write, reload so the view reflects the new state immediately.
    const after = async <T>(p: Promise<T>): Promise<T | undefined> => {
      const done = await session.run(() => p)
      afterWrite = { target, gen: generation }
      onWrote?.()
      await load()
      return done
    }
    if (target.mode === 'unstaged') {
      return {
        apply: {
          label: 'Stage',
          run: async (c) => {
            await after(SetStagedContent(path, file, shownOld, c, encoding, endings))
          },
        },
        // What a discard throws away is kept for Undo (#1234).
        revert: {
          label: 'Discard',
          danger: true,
          run: async (c) => showDiscarded(path, await after(SetWorkTreeContent(path, file, shownNew, c, encoding))),
        },
      }
    }
    if (target.mode === 'staged') {
      // Unstaging rebuilds the index from HEAD plus the changes being kept.
      return {
        revert: {
          label: 'Unstage',
          run: async (c) => {
            await after(SetStagedContent(path, file, shownNew, c, encoding, endings))
          },
        },
      }
    }
    return {}
  })

  const modeLabel = { commit: '', compare: '', staged: 'Staged', unstaged: 'Unstaged', conflict: 'Conflict', history: '', blame: '', found: '' }
  /** A comparison names its two commits beside the file: "df840f3 → c0e582a". */
  let compareLabel = $derived.by(() => {
    if (target.mode !== 'compare') return ''
    const [from, to] = (target.commit ?? '').split('..')
    return `${from ? from.slice(0, 7) : 'nothing'} → ${(to ?? '').slice(0, 7)}`
  })
</script>

<div class="diffview">
  <header class="view-head">
    <button class="btn quiet" onclick={onClose} title="Back to the graph"><Icon name="back" />Back</button>
    <span class="view-file" title={target.file}
      >{target.oldPath && target.oldPath !== target.file ? `${target.oldPath} → ` : ''}{target.file}</span
    >
    {#if modeLabel[target.mode]}<span class="view-badge">{modeLabel[target.mode]}</span>{/if}
    {#if compareLabel}<span class="view-badge ids" title="From the first commit’s files to the second’s">{compareLabel}</span>{/if}
    {#if contents?.kind === 'text' && engine && layout !== 'file'}
      <span class="engine {engine.kind}" title={engine.title}
        >{#if engine.kind === 'reading'}<span class="dots" aria-hidden="true"><span></span><span></span><span></span></span>{:else}<span
            class="dot"
            aria-hidden="true"
          ></span>{/if}{engine.label}</span
      >
    {/if}
    {#if form?.endings && layout !== 'file'}<span class="form-chip" title={form.endings.title}>{form.endings.label}</span>{/if}
    {#if form?.charset}<span class="form-chip" title={form.charset.title}>{form.charset.label}</span>{/if}
    <span class="spacer"></span>
    {#if onOpen}
      <button class="btn quiet" onclick={() => onOpen({ mode: 'history', file: target.file })}>History</button>
      {#if contents?.kind !== 'submodule'}
        <button
          class="btn quiet"
          onclick={() =>
            onOpen({ mode: 'blame', file: target.file, commit: newSideCommit(target) })}
          >Blame</button
        >
      {/if}
    {/if}
    {#if tool && toolTarget(target) && contents?.kind !== 'submodule'}
      <button class="btn quiet" onclick={() => void openInDiffTool(path, toolTarget(target)!)} title="Opens it with git difftool, in the tool {tool.key} names"
        ><Icon name="external" />Open in {tool.name}</button
      >
    {/if}
    <!-- The file as it is in the working tree, in other apps (#1236). -->
    {#if contents && contents.kind !== 'submodule' && contents.new?.exists !== false}
      {const said = $derived(editorLabel(editorLine))}
      <button class="btn quiet icon" aria-label={said} title={said} onclick={() => void openInEditor(path, target.file, editorLine)}><Icon name="edit" /></button>
    {/if}
    <button class="btn quiet icon" aria-label={SHOW_IN} title={SHOW_IN} onclick={() => void showInFileManager(path, target.file)}><Icon name="folder-open" /></button>
    {#if contents?.kind === 'text'}
      <button class="btn quiet" aria-pressed={wrap.on} onclick={toggleWrap} title="Wrap long lines ({formatShortcut('Alt+Z')})"
      ><Icon name="wrap" />Wrap</button
    >
      {#if diff?.language && layout !== 'file'}
        <span class="segmented" role="group" aria-label="Compare by">
          <button aria-pressed={readAs === 'code'} onclick={() => (readAs = 'code')} title="Compare the code: tokens, formatting and renames">Code</button>
          <button aria-pressed={readAs === 'lines'} onclick={() => (readAs = 'lines')} title="Compare whole lines, as git does">Lines</button>
        </span>
        <!-- The app's switch (style.css): a checkbox, its track drawn after it (#1032). -->
        <label
          class="switch hide"
          title={stages
            ? 'Off while you stage: you see exactly what will be written'
            : diff.engine !== 'code'
              ? 'Lines show every change'
              : 'Hide changes that only touch whitespace, line breaks or how a value is written'}
        >
          <input type="checkbox" role="switch" checked={hiding} disabled={stages || diff.engine !== 'code'} onchange={() => (hide = !hide)} />
          <span class="track" aria-hidden="true"></span>
          Hide formatting{#if stages}<Icon name="lock" size={13} />{/if}
        </label>
      {/if}
      <span class="segmented" role="group" aria-label="Diff layout">
        <button aria-pressed={layout === 'unified'} onclick={() => setLayout('unified')}>Unified</button>
        <button aria-pressed={layout === 'split'} onclick={() => setLayout('split')}>Split</button>
        <button aria-pressed={layout === 'file'} onclick={() => setLayout('file')} title="The whole file as of this version">File</button>
      </span>
      {#if layout === 'file' && previewer}
        <span class="segmented" role="group" aria-label="File view">
          <button aria-pressed={rendered} onclick={() => setRendered(true)}>Rendered</button>
          <button aria-pressed={!rendered} onclick={() => setRendered(false)}>Raw</button>
        </span>
      {/if}
    {/if}
  </header>

  {#if contents?.kind === 'text' && contents.encoding}
    <p class="fallback" role="status"><Icon name="info" size={15} />Shown as Windows-1252: the file isn’t UTF-8.</p>
  {/if}
  {#if contents?.kind === 'text' && contents.endings}
    {const own = $derived(contents.endings === '\r\n' ? 'CRLF' : 'LF')}
    <!-- git sets the difference aside, and the other side came with the file's endings (#1223). -->
    <p class="fallback" role="status"><Icon name="info" size={15} />The file’s lines end in {own}, where git checks it out with {own === 'LF' ? 'CRLF' : 'LF'}. Git doesn’t count that as a change, and neither does this diff.</p>
  {/if}
  {#if contents?.kind === 'text' && diff && layout !== 'file' && fallbackNote}
    <p class="fallback" role="status">
      <Icon name="info" size={15} />{fallbackNote}
      {#if diff.engine === 'lines' && retried(diff.fallback) && !anyway}
        <button class="btn sm quiet" onclick={() => (anyway = true)}>Read it as code anyway</button>
      {/if}
    </p>
  {/if}
  {#if contents?.kind === 'text' && diff && layout !== 'file' && !endingsOnly}
    <div class="summary" role="group" aria-label="What changed">
      {#if code}
        {#if code.changes}<span class="sum"><span class="swatch change" aria-hidden="true"></span>{count(code.changes, 'change', 'changes')}</span>{/if}
        {#each code.renames.slice(0, 2) as r (r.from)}
          <!-- One item in the flex row, so the comma stays with the name before it. -->
          <span class="sum"><span class="swatch rename" aria-hidden="true"></span><span>rename: <code>{r.from}</code> → <code>{r.to}</code>, {count(r.count, 'place', 'places')}</span></span>
        {/each}
        {#if code.renames.length > 2}<span class="sum">{count(code.renames.length - 2, 'more rename', 'more renames')}</span>{/if}
      {:else}
        {#if diff.added}<span class="sum"><span class="swatch add" aria-hidden="true"></span>{count(diff.added, 'line added', 'lines added')}</span>{/if}
        {#if diff.removed}<span class="sum"><span class="swatch del" aria-hidden="true"></span>{count(diff.removed, 'line removed', 'lines removed')}</span>{/if}
      {/if}
      {#if diff.moves?.length}<span class="sum"><span class="swatch move" aria-hidden="true"></span>{count(diff.moves.length, 'move', 'moves')}</span>{/if}
      {#if code?.formatting}
        {#if hiding}
          <span class="sum hidden-note">{count(code.formatting, 'formatting change', 'formatting changes')} hidden</span>
          <button class="link" onclick={() => (hide = false)}>Show {code.formatting === 1 ? 'it' : 'them'}</button>
        {:else}
          <span class="sum"><span class="swatch format" aria-hidden="true"></span>{count(code.formatting, 'formatting change', 'formatting changes')}</span>
        {/if}
      {/if}
      <span class="spacer"></span>
      {#if stops.length}
        <span class="where" title="Lines matched by {diff.algorithm}">{current >= 0 ? `${current + 1} of ${stops.length}` : code ? count(stops.length, 'place', 'places') : count(stops.length, 'change', 'changes')}</span>
        {#if layout === 'unified'}
          <button class="step" aria-label="Previous change" title="Previous change (Shift+F7)" onclick={() => step(-1)}
            ><span class="flip"><Icon name="chevron" size={14} /></span></button
          >
          <button class="step" aria-label="Next change" title="Next change (F7)" onclick={() => step(1)}><Icon name="chevron" size={14} /></button>
        {/if}
      {/if}
    </div>
  {/if}

  <div class={['body code-ground', layout === 'split' && contents?.kind === 'text' && 'fill']} bind:this={body}>
    {#if !contents}
      <Loading />
    {:else if contents.kind === 'missing'}
      {#key (contents.missing ?? []).join()}
        <NotDownloaded {path} ids={contents.missing ?? []} onDone={() => (downloaded += 1)} />
      {/key}
    {:else if contents.kind === 'submodule'}
      <!-- A repository of its own, recorded by the commit it's on: not a file to read (#1222). -->
      {const name = $derived(target.file.split('/').pop())}
      <div class="notice submodule">
        <p><strong>{name}</strong> is a submodule: a repository of its own, recorded here by the commit it’s on.</p>
        <!-- Its hashes in mono, as everywhere else. -->
        <p>{#each submoduleChange(contents).split(/\b([0-9a-f]{7})\b/) as part, i (i)}{#if i % 2}<code>{part}</code>{:else}{part}{/if}{/each}</p>
        <!-- The commits between, read inside it (#1240). -->
        <SubmoduleMoves {path} file={target.file} {contents} mode={target.mode} bind:notHere={submoduleNotHere} />
        {#if contents.new.exists && !submoduleNotHere}
          <button class="btn secondary" onclick={() => openSubmodule(path, target.file)}><Icon name="folder-open" size={14} />Open {name} as a tab</button>
        {/if}
      </div>
    {:else if contents.kind === 'large' && previewer?.binary && previewer.large && contents.new.exists}
      {#key target.file + (target.commit ?? '') + target.mode}
        <previewer.component path={target.file} text="" {loadImage} openFile={openRelated} {loadData} />
      {/key}
    {:else if contents.kind === 'large'}
      <div class="notice">
        <p>
          This file is large ({(Math.max(contents.old.size, contents.new.size) / (1 << 20)).toFixed(1)} MB). Showing it may be
          slow.
        </p>
        <button class="btn secondary" onclick={() => (force = true)}>Load anyway</button>
      </div>
    {:else if contents.kind === 'binary' && previewer?.binary && contents.new.exists}
      {#key target.file + (target.commit ?? '') + target.mode}
        <previewer.component path={target.file} text="" {loadImage} openFile={openRelated} {loadData} />
      {/key}
    {:else if contents.kind === 'binary'}
      {const utf16 = $derived([contents.old.charset, contents.new.charset].some((c) => c?.startsWith('utf-16')))}
      <p class="muted">
        {utf16 ? 'Text in UTF-16, which git compares as binary' : 'Binary file'}. Sizes: {contents.old.exists ? contents.old.size : '—'} → {contents.new.exists ? contents.new.size : '—'} bytes.
      </p>
    {:else if contents.kind === 'image'}
      <ImageDiff {contents} />
    {:else if endingsOnly && layout !== 'file'}
      <!-- Every line would show as removed and added again, for an ending (#1239). -->
      <div class="notice endings" role="status">
        <p><strong>{onlyEndingsNote(contents)}</strong></p>
        <p>{onlyEndingsDetail(contents)}</p>
        {#if !contents.storedEndings}
          <button class="btn secondary" onclick={() => (everyLine = true)}>Show every line</button>
        {/if}
      </div>
    {:else if layout === 'file'}
      {#if !contents.new.exists}
        <p class="muted hint">Deleted here. Showing the file as it was before.</p>
      {/if}
      {const text = $derived(contents.new.exists ? contents.new.text : contents.old.text)}
      {#if previewer && rendered}
        {#if pictures.length}
          <div class="pictures-note">
            <NotDownloaded {path} inline ids={pictures} about={pictures.length === 1 ? 'a picture this preview shows' : `${pictures.length} pictures this preview shows`} onDone={picturesDownloaded} />
          </div>
        {/if}
        {#key picturesIn}
          <previewer.component path={target.file} {text} oldText={contents.new.exists && contents.old.exists ? contents.old.text : undefined} {loadImage} openFile={openRelated} />
        {/key}
      {:else}
        <FileView path={target.file} {text} />
      {/if}
    {:else if layout === 'split' && diff}
      <SplitDiff
        path={target.file}
        oldText={contents.old.text}
        newText={contents.new.text}
        {diff}
        {actions}
        ribbon={prefs.diffRibbon}
        hideFormatting={hiding}
        {stops}
        {current}
        {jump}
        {labels}
        find={target.mode === 'commit' ? target.find : undefined}
        onStep={step}
        onPick={pick}
        onCompare={(k) => (comparing = k)}
      />
    {:else if diff}
      <UnifiedDiff
        path={target.file}
        oldText={contents.old.text}
        newText={contents.new.text}
        {diff}
        {actions}
        hideFormatting={hiding}
        {stops}
        {current}
        {jump}
        find={target.mode === 'commit' ? target.find : undefined}
        onPick={pick}
        onCompare={(k) => (comparing = k)}
      />
    {/if}
    {#if comparing >= 0 && diff?.moves?.[comparing] && contents?.kind === 'text'}
      <MoveCompare
        path={target.file}
        move={diff.moves[comparing]}
        oldText={contents.old.text}
        newText={contents.new.text}
        language={diff.language}
        onClose={() => (comparing = -1)}
      />
    {/if}
  </div>
</div>

<style>
  /* Commit ids keep their case, which the badge would raise. */
  .view-badge.ids {
    text-transform: none;
    letter-spacing: 0;
  }

  .diffview {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }

  .spacer {
    flex: 1;
  }

  .body {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }

  /* The split view scrolls its own sides. */
  .body.fill {
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  .body.fill > :global(*:first-child) {
    flex: 1;
    min-height: 0;
  }

  .summary {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 14px;
    padding: 6px 14px;
    border-bottom: 1px solid var(--paper-edge);
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink-soft);
  }

  .sum {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .swatch {
    width: 14px;
    height: 10px;
    border-radius: 2px;
  }

  .swatch.add {
    background: color-mix(in srgb, var(--diff-add) 45%, transparent);
  }

  .swatch.del {
    background: color-mix(in srgb, var(--diff-del) 35%, transparent);
  }

  .swatch.move {
    background: color-mix(in srgb, var(--diff-move-0) 35%, transparent);
  }

  .swatch.change {
    background: linear-gradient(90deg, color-mix(in srgb, var(--diff-del) 40%, transparent), color-mix(in srgb, var(--diff-add) 45%, transparent));
  }

  .swatch.rename {
    background: color-mix(in srgb, var(--diff-rename) 45%, transparent);
  }

  .swatch.format {
    border: 1px dashed var(--ink-faint);
  }

  .sum code {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
  }

  .hidden-note {
    font-style: italic;
    color: var(--ink-mute);
  }

  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--link);
    font: inherit;
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, var(--link) 35%, transparent);
    text-underline-offset: 3px;
    cursor: pointer;
  }

  /* The engine chip: teal when read as code, plain for lines. */
  .engine {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 8px;
    border-radius: 999px;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    white-space: nowrap;
  }

  .engine.code,
  .engine.reading {
    background: color-mix(in srgb, var(--accent-a) 12%, transparent);
    color: var(--accent-a);
  }

  .engine.lines {
    background: var(--paper-warm);
    color: var(--ink-soft);
  }

  .engine .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: currentColor;
  }

  .engine.lines .dot {
    background: var(--ink-faint);
  }

  .dots {
    display: inline-flex;
    gap: 2px;
  }

  .dots span {
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: currentColor;
    animation: ink 1.2s cubic-bezier(0.2, 0.6, 0.2, 1) infinite;
  }

  .dots span:nth-child(2) {
    animation-delay: 0.2s;
  }

  .dots span:nth-child(3) {
    animation-delay: 0.4s;
  }

  @keyframes ink {
    0%,
    100% {
      opacity: 0.25;
    }
    50% {
      opacity: 1;
    }
  }

  /* Less motion: the system asks for it, or the theme is High Contrast (data-less-motion, #1163). */
  :global(:root[data-less-motion]) .dots span {
    animation: none;
    opacity: 0.7;
  }

  /* The app's switch, set in the toolbar's type; it draws itself (style.css). */
  .hide {
    gap: 8px;
    padding: 4px 6px;
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink);
  }

  .hide:has(input:disabled) {
    color: var(--ink-mute);
    cursor: default;
  }

  .fallback {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    margin: 0;
    padding: 6px 14px;
    border-bottom: 1px solid var(--paper-edge);
    background: var(--warning-wash);
    color: var(--ink);
    font-size: calc(13px * var(--ui-scale));
  }

  .where {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-mute);
  }

  .step {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 26px;
    margin-left: -8px;
    border: 1px solid var(--paper-edge);
    border-radius: 8px;
    background: var(--paper);
    color: var(--ink-soft);
    cursor: pointer;
  }

  .step:first-of-type {
    margin-left: 0;
  }

  .step:hover {
    color: var(--ink);
    border-color: var(--ink-faint);
  }

  .flip {
    display: inline-flex;
    transform: rotate(180deg);
  }

  .notice {
    padding: 16px;
  }

  .notice.submodule p,
  .notice.endings p {
    margin: 0 0 10px;
    max-width: 60ch;
  }

  /* How the file is stored (#1239): its line endings and encoding, when they're worth a word. */
  .form-chip {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--paper-warm);
    color: var(--ink-soft);
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    white-space: nowrap;
  }

  .notice.submodule code {
    font-family: var(--font-mono);
  }

  .pictures-note {
    padding: 12px 32px;
    border-bottom: 1px solid var(--hairline);
    background: var(--paper-warm);
    font-size: calc(13px * var(--ui-scale));
  }

  .muted {
    color: var(--ink-mute);
    padding: 10px 14px;
    margin: 0;
  }

  .hint {
    font-size: calc(13px * var(--ui-scale));
    font-style: italic;
  }
</style>
