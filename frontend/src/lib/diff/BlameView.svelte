<script lang="ts">
  import { untrack } from 'svelte'
  import Icon from '../ui/Icon.svelte'
  import { Blame, BlameBlock, BlameDownloading, BlameNeeds, BlameSkipped, BlameSkips, BlameStep, BlameTrack, CancelDownload, DownloadFiles, FileDiff, RestoreBlock, RestorePlan, RestoreVersion, UndoRestore } from '../../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
  import RestoreDialog from './RestoreDialog.svelte'
  import BlockPanel from './BlockPanel.svelte'
  import VersionTrack from './VersionTrack.svelte'
  import { dismissProblem, freshProblems, inRepository, loadSkip, problemText, saveSkip, skipTitle } from './skips'
  import { ageBucket, blameBackward, blameForward, blameForwardSkipped, changedLines, changeRows, fillBlame, loadWay, saveWay, stepIndex, textLines, trackSteps, type Blamed, type ReadWay, type Step } from './track'
  import type * as app from '../../../bindings/github.com/git-revenge/gitrevenge/internal/app/models.js'
  import type * as git from '../../../bindings/github.com/git-revenge/gitrevenge/internal/git/models.js'
  import { errorText } from '../errors'
  import Busy from '../ui/Busy.svelte'
  import { formatTime, laneVar } from '../graph/draw'
  import { day } from '../thisClone'
  import { formatShortcut, provideCommands } from '../commands.svelte'
  import { editorLabel, openInEditor } from '../outside'
  import { session } from '../session.svelte'
  import type { DiffTarget } from './DiffView.svelte'
  import { highlightLines, languageFor, type Token } from './highlight'
  import { toggleWrap, wrap, wrapCommand } from './wrap.svelte'
  import Loading from '../ui/Loading.svelte'

  let {
    path,
    file,
    rev = '',
    line = 0,
    writeAs = '',
    skipEdits = 0,
    onClose,
    onOpen,
    onReveal,
  }: {
    path: string
    file: string
    rev?: string
    /** A line (1-based) to wash and bring into view, as Find in files opens one (#980). */
    line?: number
    /** The file's name today, when this is its blame under an older name, from before a
     * rename: a version restored is written under it (#1082). */
    writeAs?: string
    /** Goes up when a commit goes on or off the list blame skips (#1418): it's read again. */
    skipEdits?: number
    onClose: () => void
    onOpen: (t: DiffTarget) => void
    /** Shows a commit in the graph. */
    onReveal: (commit: string) => void
  } = $props()

  let lines = $state<git.BlameLine[] | null>(null)
  let tokens = $state<Token[][]>([])

  /** A stable color per commit, so a commit's blocks read as one: the newest version's
   * commits first, so they keep their colours at an older one. */
  let colorOf = $derived.by(() => {
    const m: Record<string, number> = {}
    let n = 0
    for (const l of [...(lines ?? []), ...(olderBlame ?? [])]) if (!(l.commit in m)) m[l.commit] = n++
    return m
  })

  // The commits the project lists for blame to look past (#1403), such as a formatter's run: how
  // many there are, what's wrong with the lists, and whether they're skipped here.
  let skips = $state<git.SkipList | null>(null)
  let skipping = $state(loadSkip(untrack(() => path), localStorage))
  let problems = $state<git.SkipProblem[]>([])
  /** The line whose skipped commit is being named, and the commit once it's known. */
  let passed = $state<{ line: number; added: boolean; by: git.BlameLine | null; problem: string } | null>(null)

  $effect(() => {
    const p = path
    void reloads
    void BlameSkips(p)
      .then((list) => {
        if (p !== path || !list) return
        skips = list
        problems = freshProblems(list.problems ?? [], p, localStorage)
      })
      .catch(() => {
        // The lists are extra: blame says what's wrong if it can't run.
      })
  })

  /** Skips the listed commits, or stops: who wrote each line is read again, at every version. */
  async function toggleSkip() {
    const on = !skipping
    skipping = on
    saveSkip(path, on, localStorage)
    passed = null
    blameOf.clear()
    olderBlame = null
    if (!newest && older?.kind === 'text') settle(at)
    if (!lines) return
    const [f, r] = [file, rev]
    const res = await session.run(() => Blame(path, f, r, on))
    if (!res || f !== file || r !== rev || on !== skipping) return
    // The text is the same, so its colours stay as they are.
    if (res.length === lines?.length) lines = res
    else await show(f, res)
  }

  function dismiss(p: git.SkipProblem) {
    dismissProblem(p, skips?.problems ?? [], path, localStorage)
    problems = problems.filter((x) => x !== p)
  }

  /** Names the commit skipped at a marked line of the version shown, or puts its name away. */
  async function askPassed(l: Blamed, line: number) {
    if (passed?.line === line) {
      passed = null
      return
    }
    // One that added the line has it still. git only marks a line it looked past.
    const mine = { line, added: !!l.added, by: l.added ? ({ ...l } as git.BlameLine) : null, problem: '' }
    passed = mine
    if (l.added) return
    const [f, r] = [file, rev]
    const still = () => f === file && r === rev && passed?.line === line && !passed.by
    try {
      const by = await BlameSkipped(path, f, newest ? r : (steps[at]?.id ?? ''), line)
      if (still() && by?.commit) passed = { ...mine, by }
    } catch (err) {
      if (still()) passed = { ...mine, problem: errorText(err) }
    }
  }

  // In a partial clone, blame reads versions that were never downloaded: it asks first, and
  // they come in one download (#1003). Git would fetch them one at a time.
  let ask = $state<{ versions: number; missing: string[] } | null>(null)
  let downloading = $state(false)
  let failed = $state('')
  let token = ''

  async function show(f: string, res: git.BlameLine[] | null | undefined) {
    lines = res ?? []
    const text = lines.map((l) => l.line).join('\n')
    tokens = highlightLines(text, null)
    const lang = await languageFor(f)
    if (lang && f === file) tokens = highlightLines(text, lang)
  }

  // The track through the file's versions (#1078). The newest step is the blame above; any
  // other shows that version's text, and what it changed, from FileDiff.
  let steps = $state<Step[]>([])
  let renamedFrom = $state('')
  let at = $state(0)
  /** The step whose blame is the view's own: the newest, or blamed at a commit, that
   * commit's version, with newer ones after it on the track (#1083). */
  let home = $state(0)
  let newest = $derived(steps.length === 0 || at === home)
  /** An older version, as read: its lines and the ones it changed, or why there's no text. */
  type Older = { at: number; kind: string; lines: string[]; tokens: Token[][]; changed: Set<number>; first: number; oldLines: string[]; blocks: Block[] }
  type Block = { oldStart: number; oldEnd: number; newStart: number; newEnd: number }
  let older = $state<Older | null>(null)
  /** Set once the person moves along the track, so a step brings its change into view, and
   * opening the view still goes to the line asked for. */
  let stepped = $state(false)
  /** Whether the version shown has its change washed and brought into view. That's after a
   * step, and when the view is blamed at a commit, for what that commit changed (#1172). A
   * line asked for comes first. */
  let arrived = $derived(stepped || (!!rev && !line))
  let want = -1
  let reading = false

  /** Reads the step wanted, and once it's in, the one wanted since: while dragging, only the
   * latest is read. */
  async function readSteps() {
    if (reading) return
    reading = true
    try {
      while (want >= 0 && want < steps.length && want !== home && older?.at !== want) {
        const i = want
        const s = steps[i]
        const [f, r] = [file, rev]
        const res = await FileDiff(path, s.id ? 'commit' : 'worktree', s.id, file, '', false, 'lines').catch((err) => {
          session.error = errorText(err)
          return null
        })
        if (f !== file || r !== rev || !res) return
        if (i !== want) continue
        const kind = res.contents.kind
        const text = kind === 'text' ? res.contents.new.text : ''
        const changed = changedLines(res.diff?.blocks ?? [])
        const view: Older = { at: i, kind, lines: textLines(text), tokens: highlightLines(text, null), changed, first: changed.size ? Math.min(...changed) : -1, oldLines: kind === 'text' ? textLines(res.contents.old.text) : [], blocks: res.diff?.blocks ?? [] }
        blocksOf.set(s.id, res.diff?.blocks ?? [])
        older = view
        olderBlame = kind === 'text' ? (blameOf.get(s.id) ?? null) : null
        if (kind === 'text' && !olderBlame) settle(i)
        const lang = await languageFor(file)
        // older is a proxy of view now, never the same object: the step says it's still this one.
        if (lang && older?.at === i && f === file && r === rev) older = { ...view, tokens: highlightLines(text, lang) }
      }
    } finally {
      reading = false
    }
  }

  // Restoring (#1082): a version, or a block's lines, written into the working tree as a
  // change to commit or throw away. It asks first, and Undo brings back what was there.
  /** The file written: today's name, when this is its blame from before a rename. */
  let target = $derived(writeAs || file)
  /** Its name in the versions shown, when that isn't today's. */
  let sourceName = $derived(writeAs ? file : '')
  type RestoreAsk = { commit: string; lines: { from: number; to: number } | null; at: string; text: string[]; encoding: string; plan: app.RestorePlan | null }
  let asking = $state<RestoreAsk | null>(null)
  let restoring = $state(false)
  let restoreProblem = $state('')
  let restored = $state<{ id: string; said: string } | null>(null)
  let restores = $state(0)
  /** Goes up after a restore or its Undo, and when the list of commits to skip is changed from a
   * commit's menu: the track and the blame read the file again. */
  let reloads = $derived(restores + skipEdits)

  async function askVersion() {
    const commit = steps[at]?.id
    if (!commit) return
    asking = { commit, lines: null, at: '', text: [], encoding: '', plan: null }
    restoreProblem = ''
    try {
      const plan = await RestorePlan(path, target, commit, sourceName)
      if (asking?.commit === commit && !asking.lines) asking = { ...asking, plan }
    } catch (err) {
      restoreProblem = errorText(err)
    }
  }

  function askLines(v: git.BlockVersion) {
    if (!block) return
    asking = { commit: v.id, lines: { from: block.from, to: block.to }, at: block.commit, text: (v.lines ?? []).filter((l) => l.kind !== '-').map((l) => l.text), encoding: v.encoding, plan: null }
    restoreProblem = ''
  }

  async function restoreAsked() {
    const a = asking
    if (!a) return
    restoring = true
    restoreProblem = ''
    try {
      const done = a.lines ? await RestoreBlock(path, target, sourceName, a.at, a.lines.from, a.lines.to, a.text, a.encoding) : await RestoreVersion(path, target, a.commit, sourceName)
      const sha = a.commit.slice(0, 7)
      const said = a.lines ? (a.lines.from === a.lines.to ? `Line ${a.lines.from} is as it was at ${sha}.` : `Lines ${a.lines.from} to ${a.lines.to} are as they were at ${sha}.`) : `${target} is as it was at ${sha}.`
      restored = { id: done.id, said }
      asking = null
      block = null
      restores++
    } catch (err) {
      restoreProblem = errorText(err)
    } finally {
      restoring = false
    }
  }

  async function undoRestore() {
    const r = restored
    if (!r) return
    restored = null
    try {
      await UndoRestore(path, r.id)
      restores++
    } catch (err) {
      session.error = errorText(err)
    }
  }

  // Three ways to read a version (#1080), the choice kept for each repository.
  let way = $state<ReadWay>(loadWay(untrack(() => path), localStorage))
  function setWay(w: ReadWay) {
    way = w
    saveWay(path, w, localStorage)
  }

  // Rewind these lines (#1081): a block's own history, beside the code. Select lines, or use
  // a blame block's button, at any version that's a commit.
  /** The commit the version shown is, or "" for the work tree, which has no history yet. */
  let shownCommit = $derived(steps.length ? (steps[at]?.id ?? '') : rev || 'HEAD')
  let canRewind = $derived(!!shownCommit && way !== 'changes')
  let block = $state<{ from: number; to: number; commit: string; versions: git.BlockVersion[] | null; problem: string } | null>(null)
  /** Lines selected in the code, as the bar under it names them. */
  let picked = $state<{ from: number; to: number } | null>(null)
  let body = $state<HTMLElement>()
  /** Open in editor's line (#1236): the lines picked, or the one opened at, when the version shown
   * is the one on disk. An older version's lines may be elsewhere now. */
  let editorLine = $derived(!rev && newest ? (picked?.from ?? line ?? 0) : 0)
  let editorSaid = $derived(editorLabel(editorLine))

  async function rewind(from: number, to: number) {
    const commit = shownCommit
    if (!commit) return
    const asked = { from, to, commit, versions: null, problem: '' }
    block = asked
    picked = null
    try {
      const versions = await BlameBlock(path, file, commit, from, to)
      if (block?.commit === commit && block.from === from && block.to === to) block = { ...asked, versions }
    } catch (err) {
      if (block?.commit === commit && block.from === from) block = { ...asked, problem: errorText(err) }
    }
  }

  /** The block of lines a blame block's first line starts: as far as the same commit runs. */
  function blockAt(blamed: Blamed[], i: number): { from: number; to: number } | null {
    const c = blamed[i]?.commit
    if (!c || (i > 0 && blamed[i - 1]?.commit === c)) return null
    let end = i
    while (end + 1 < blamed.length && blamed[end + 1].commit === c) end++
    return { from: i + 1, to: end + 1 }
  }

  /** Shows the whole file at one of the block's versions, when the track has it. */
  function showAt(commit: string) {
    const i = steps.findIndex((s) => s.id === commit)
    if (i >= 0) goTo(i)
  }

  // A selection in the code names its lines, for the bar under it.
  $effect(() => {
    const el = body
    if (!el) return
    const onSelect = () => {
      const sel = document.getSelection()
      if (!sel || sel.isCollapsed || !sel.anchorNode || !sel.focusNode || !el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) {
        picked = null
        return
      }
      const lineOf = (n: Node) => Number((n instanceof Element ? n : n.parentElement)?.closest('tr[data-line]')?.getAttribute('data-line') ?? 0)
      const [a, b] = [lineOf(sel.anchorNode), lineOf(sel.focusNode)]
      picked = a && b ? { from: Math.min(a, b), to: Math.max(a, b) } : null
    }
    document.addEventListener('selectionchange', onSelect)
    return () => document.removeEventListener('selectionchange', onSelect)
  })

  /** The newest version against the one before, for What changed there. Older versions
   * carry theirs. */
  let newestDiff = $state<{ id: string; before: string[]; after: string[]; blocks: Block[] } | null>(null)
  $effect(() => {
    const s = steps[home]
    if (way !== 'changes' || !newest || !s || newestDiff?.id === s.id) return
    const [f, r] = [file, rev]
    void FileDiff(path, s.id ? 'commit' : 'worktree', s.id, file, '', false, 'lines')
      .then((res) => {
        if (f !== file || r !== rev || res.contents.kind !== 'text') return
        newestDiff = { id: s.id, before: textLines(res.contents.old.text), after: textLines(res.contents.new.text), blocks: res.diff?.blocks ?? [] }
      })
      .catch(() => {})
  })

  /** What changed, at the step shown: its lines, with the ones it took out put back. */
  let changes = $derived.by(() => {
    if (way !== 'changes') return null
    if (newest) return newestDiff ? changeRows(newestDiff.before, newestDiff.after, newestDiff.blocks) : null
    return older?.kind === 'text' ? changeRows(older.oldLines, older.lines, older.blocks) : null
  })
  /** The first row What changed adds or takes out: brought into view as Who wrote it's is. */
  let firstChange = $derived(changes ? changes.findIndex((r) => r.kind !== 'same') : -1)

  /** How old each line is: versions back from the one shown, as How old washes it. */
  let indexOf = $derived(stepIndex(steps))
  function ageOf(l: Blamed | undefined): string {
    if (!l) return ''
    const i = uncommitted(l.commit) ? indexOf.get('') : indexOf.get(l.commit)
    return ageBucket(i === undefined ? undefined : at - i)
  }

  // Who wrote each line at an older version (#1079): read once the handle has settled, never
  // on each step of a drag, and kept, so going back to one is instant. A version next to one
  // already read is worked out from it: forward with no git at all, back with git blame of
  // only the lines the step changed. So is a version blame skips, whose lines aren't its own.
  /** Each version's blame, by commit ("" for the work tree), and its change against the one
   * before, from FileDiff. Plain maps: what shows is olderBlame. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const blameOf = new Map<string, Blamed[]>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const blocksOf = new Map<string, { oldStart: number; oldEnd: number; newStart: number; newEnd: number }[]>()
  let olderBlame = $state<Blamed[] | null>(null)
  /** Whether the version shown has marks, and so a column for them. */
  let marked = $derived(((newest ? lines : olderBlame) ?? []).some((l) => l.past || l.added))
  let settleTimer: ReturnType<typeof setTimeout> | undefined
  /** How long the handle has to rest on a version before its blame is read. */
  const SETTLE_MS = 250

  /** Keeps a version's blame, letting the longest-kept go past a few dozen: on a big file
   * each is thousands of lines. */
  function keep(id: string, blamed: Blamed[]) {
    blameOf.delete(id)
    blameOf.set(id, blamed)
    while (blameOf.size > 40) blameOf.delete(blameOf.keys().next().value!)
  }

  function settle(i: number) {
    clearTimeout(settleTimer)
    settleTimer = setTimeout(() => void blameAt(i), SETTLE_MS)
  }

  /** The blame of step i, and the change of the step after it, read if need be. */
  async function blocksAt(i: number) {
    const s = steps[i]
    const known = blocksOf.get(s.id)
    if (known) return known
    const res = await FileDiff(path, s.id ? 'commit' : 'worktree', s.id, file, '', false, 'lines').catch(() => null)
    if (!res?.diff?.blocks) return null
    blocksOf.set(s.id, res.diff.blocks)
    return res.diff.blocks
  }

  async function blameAt(i: number) {
    const [f, r, skip] = [file, rev, skipping]
    const s = steps[i]
    const view = older
    if (!s || !view || view.at !== i || view.kind !== 'text') return
    const still = () => f === file && r === rev && skip === skipping && at === i && older?.at === i
    let got: Blamed[] | null = blameOf.get(s.id) ?? null
    try {
      const before = i > 0 ? blameOf.get(steps[i - 1].id) : undefined
      const after = i < steps.length - 1 ? blameOf.get(steps[i + 1].id) : undefined
      // The work tree, after a home at a commit, is blamed as it is: its own lines have no commit.
      if (!got && !s.id && still()) got = await Blame(path, file, '', skip)
      const asked = async (part: ReturnType<typeof blameBackward>) => (part && still() ? fillBlame(part.known, part.ranges.length ? ((await BlameStep(path, file, s.id, part.ranges, skip)) ?? []) : []) : null)
      if (!got && s.id && before && !s.merge) {
        const blocks = blocksOf.get(s.id) ?? []
        got = skip && s.skipped ? await asked(blameForwardSkipped(before, blocks, view.lines.length)) : blameForward(before, blocks, view.lines, s)
      }
      if (!got && s.id && after) {
        const blocks = await blocksAt(i + 1)
        got = await asked(blocks && blameBackward(after, blocks, view.lines.length))
      }
      if (!got && s.id && still()) got = await BlameStep(path, file, s.id, [], skip)
    } catch {
      // Not downloaded, or git failed: the text stands without who wrote it.
      got = null
    }
    if (!got || got.length !== view.lines.length || skip !== skipping) return
    keep(s.id, got)
    if (still()) olderBlame = got
  }

  // The newest version's blame is the view's own: the track starts from it.
  $effect(() => {
    const newestStep = steps[home]
    if (lines && newestStep && lines.length) keep(newestStep.id, lines)
  })

  // A partial clone: the versions the track needs, in one download (#1083).
  let trackDownloading = $state(false)
  let trackFailed = $state('')
  async function downloadTrack() {
    const [f, i] = [file, at]
    trackDownloading = true
    trackFailed = ''
    try {
      const needs = await BlameNeeds(path, file, '')
      if (needs.missing?.length) await DownloadFiles(path, `track-${Date.now()}`, needs.missing)
      if (f !== file) return
      blocksOf.clear()
      older = null
      want = i
      void readSteps()
    } catch (err) {
      trackFailed = errorText(err)
    } finally {
      trackDownloading = false
    }
  }

  function goTo(i: number) {
    if (!steps.length) return
    at = Math.max(0, Math.min(steps.length - 1, i))
    passed = null
    stepped = true
    want = at
    if (!newest) void readSteps()
  }

  /** What the newest version changed, when blame skips it (#1403): its lines are credited to
   * others, so only its change says which they are. */
  let newestSkipped = $state<{ id: string; lines: Set<number> } | null>(null)
  $effect(() => {
    const s = steps[home]
    if (!skipping || !s?.skipped || newestSkipped?.id === s.id) return
    void blocksAt(home).then((blocks) => {
      if (blocks && steps[home]?.id === s.id) newestSkipped = { id: s.id, lines: changedLines(blocks) }
    })
  })

  /** The lines the newest step changed: the newest commit's, or those not committed yet. */
  let newestChanged = $derived.by(() => {
    const s = steps[home]
    if (skipping && s?.skipped && newestSkipped?.id === s.id) return newestSkipped.lines
    // Made afresh each time and never changed after: nothing watches it change.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const out = new Set<number>()
    if (!s || !lines) return out
    lines.forEach((l, i) => {
      if (s.id ? l.commit === s.id : uncommitted(l.commit)) out.add(i)
    })
    return out
  })
  let newestFirst = $derived(newestChanged.size ? Math.min(...newestChanged) : -1)

  /** Brings a step's change into view, once for each step. */
  const toChange = (step: number) => (row: HTMLElement) => {
    void step
    row.scrollIntoView({ block: 'center' })
  }

  function carryOn() {
    if (!renamedFrom || !steps[0]) return
    onOpen({ mode: 'blame', file: renamedFrom, commit: `${steps[0].id}^`, writeAs: writeAs || file })
  }

  $effect(() => {
    const [f, r] = [file, rev]
    void reloads
    steps = []
    blameOf.clear()
    blocksOf.clear()
    olderBlame = null
    newestDiff = null
    clearTimeout(settleTimer)
    renamedFrom = ''
    older = null
    stepped = false
    want = -1
    void BlameTrack(path, f, r)
      .then((t) => {
        if (f !== file || r !== rev) return
        steps = trackSteps(t)
        renamedFrom = t.renamedFrom
        home = r && t.home >= 0 ? t.home : steps.length - 1
        at = home
      })
      .catch(() => {
        // The track is extra: blame shows without it.
      })
  })

  $effect(() => {
    const [f, r] = [file, rev]
    void reloads
    lines = null
    passed = null
    ask = null
    failed = ''
    void (async () => {
      const needs = await session.run(() => BlameNeeds(path, f, r))
      if (f !== file || r !== rev) return
      if (needs?.missing?.length) {
        ask = { versions: needs.versions, missing: needs.missing }
        return
      }
      // Turning skipping on or off reads it again by itself, keeping what shows till then.
      const skip = untrack(() => skipping)
      const res = await session.run(() => Blame(path, f, r, skip))
      if (f === file && r === rev && skip === skipping) await show(f, res)
    })()
  })

  async function downloadAndBlame() {
    if (!ask) return
    const [f, r, want] = [file, rev, ask.missing]
    const mine = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    token = mine
    downloading = true
    failed = ''
    try {
      await DownloadFiles(path, mine, want)
      // Anything blame still finds missing, such as a version from before a rename, it may
      // fetch now: the person said to download.
      const res = await BlameDownloading(path, f, r, skipping)
      if (f !== file || r !== rev) return
      ask = null
      await show(f, res)
    } catch (err) {
      if (token === mine) failed = errorText(err)
    } finally {
      if (token === mine) downloading = false
    }
  }

  function stop() {
    void CancelDownload(token)
  }

  /** How many of the file's versions are missing, in words. */
  let missingText = $derived(!ask ? '' : ask.missing.length >= ask.versions ? `any of its ${ask.versions.toLocaleString()} versions` : `${ask.missing.length.toLocaleString()} of its ${ask.versions.toLocaleString()} versions`)

  provideCommands(() => [
    wrapCommand(),
    ...(skips?.commits ? [{ id: 'blame.skip', group: 'Blame', title: skipping ? 'Blame every commit, the listed ones too' : 'Skip the listed commits in blame', keywords: 'blame ignore revs formatter skip git-blame-ignore-revs', run: () => void toggleSkip() }] : []),
    ...(steps.length > 1
      ? [
          { id: 'blame.older', group: 'Blame', title: 'The version before', keywords: 'blame history older earlier previous track', shortcut: '[', run: () => goTo(at - 1) },
          { id: 'blame.newer', group: 'Blame', title: 'The version after', keywords: 'blame history newer later next track', shortcut: ']', run: () => goTo(at + 1) },
        ]
      : []),
  ])

  const uncommitted = (c: string) => /^0+$/.test(c)

  /** Brings the line asked for into view once it's drawn. */
  const scrollHere = (row: HTMLElement) => row.scrollIntoView({ block: 'center' })
</script>

{#snippet ageKey()}
  <p class="key" aria-label="How old: the key">
    <span>Last changed:</span>
    <span><span class="swatch age-now"></span>in this version</span>
    <span><span class="swatch age-recent"></span>1 to 3 versions back</span>
    <span><span class="swatch age-while"></span>4 to 10 back</span>
    <span><span class="swatch age-old"></span>older</span>
  </p>
{/snippet}

{#snippet gutter(l: Blamed, start: boolean, block: { from: number; to: number } | null)}
  <td class="gutter" style:border-left-color={uncommitted(l.commit) ? 'transparent' : laneVar(colorOf[l.commit] ?? 0)}>
    {#if start}
      {#if uncommitted(l.commit)}
        <span class="muted">Not committed yet</span>
      {:else}
        <span class="who-when">
          <button class="sha" onclick={() => onReveal(l.commit)} title="{l.summary}&#10;Show in graph">{l.commit.slice(0, 7)}</button>
          {#if l.added}
            <!-- A skipped commit brought the line in (#1403): it's no one's before that. -->
            <span class="who before" title="{l.summary}, {l.author}, {formatTime(l.time)}">skipped, nothing earlier</span>
          {:else if l.edge}
            <!-- A shallow clone's edge (#1006): written there or earlier, in history it hasn't got. -->
            <span class="who before" title="This clone's history stops at {l.commit.slice(0, 7)}: these lines are as old as it, or older">before {day(l.time)}</span>
          {:else}
            <span class="who" title={l.author}>{l.author}</span>
            <span class="muted when">{formatTime(l.time)}</span>
          {/if}
          {#if block && canRewind}<button class="rewind" onclick={() => rewind(block.from, block.to)} aria-label={block.from === block.to ? 'Rewind line ' + block.from : 'Rewind lines ' + block.from + ' to ' + block.to} title="Rewind these lines"><Icon name="history" size={12} /></button>{/if}
        </span>
      {/if}
    {/if}
  </td>
{/snippet}

<!-- A line a skipped commit had a part in says so, beside its number (#1403). -->
{#snippet mark(l: Blamed | undefined, n: number)}
  {#if marked}
    <td class="mark-cell">
      {#if l?.past || l?.added}
        {const said = $derived(l.added ? 'Added by a skipped commit' : 'Credited past a skipped commit')}
        <button class="skip-mark" class:added={l.added} onclick={() => askPassed(l, n)} aria-expanded={passed?.line === n} aria-label="Line {n}: {said.toLowerCase()}. Say which" title={said}><Icon name={l.added ? 'ring' : 'hop'} size={14} /></button>
      {/if}
    </td>
  {/if}
{/snippet}

<div class="blame">
  <header class="view-head">
    <button class="btn quiet" onclick={onClose} title="Back"><Icon name="back" />Back</button>
    <span class="view-badge">Blame</span>
    <span class="view-file" title={file}>{file}</span>
    {#if rev}<span class="meta">at {rev.slice(0, 7)}</span>{/if}
    <span class="spacer"></span>
    {#if skips?.commits}
      <button class="btn quiet" aria-pressed={skipping} onclick={toggleSkip} title={skipTitle(skips, skipping)}><Icon name="hop" />Skip commits</button>
    {/if}
    <button class="btn quiet" aria-pressed={wrap.on} onclick={toggleWrap} title="Wrap long lines ({formatShortcut('Alt+Z')})"
      ><Icon name="wrap" />Wrap</button
    >
    <button class="btn quiet" onclick={() => onOpen({ mode: 'history', file })}>History</button>
    <!-- The file on disk in the editor (#1236), at the lines picked when they're its lines. -->
    <button class="btn quiet icon" aria-label={editorSaid} title={editorSaid} onclick={() => void openInEditor(path, writeAs || file, editorLine)}><Icon name="edit" /></button>
  </header>
  {#if steps.length > 1 && !ask}
    <VersionTrack {steps} {at} {skipping} onAt={goTo} {renamedFrom} onCarryOn={carryOn} {onReveal} {way} onWay={setWay} onRestore={steps[at]?.id ? askVersion : undefined} />
  {/if}
  {#if restored}
    <p class="restored" role="status">
      <span>{restored.said} It’s a change in the working tree, ready to commit or throw away.</span>
      <button class="btn sm" onclick={undoRestore}>Undo</button>
      <button class="btn sm quiet icon" onclick={() => (restored = null)} aria-label="Dismiss"><Icon name="close" size={12} /></button>
    </p>
  {/if}
  {#if skipping && skips}
    {#each problems as p (p.file)}
      <p class="restored problem" role="status">
        <span>{problemText(p, skips.commits)}</span>
        {#if inRepository(p)}<button class="btn sm" onclick={() => void openInEditor(path, p.file, p.line ?? 0)}>Open the list</button>{/if}
        <button class="btn sm quiet icon" onclick={() => dismiss(p)} aria-label="Dismiss" title="Dismiss until the list changes"><Icon name="close" size={12} /></button>
      </p>
    {/each}
  {/if}
  <div class="split">
  <div class="body code-ground" bind:this={body}>
    {#if ask}
      <div class="ask" role="group" aria-label="Blame {file}?">
        <h2>Blame <span class="mono">{file}</span>?</h2>
        <p>Blame reads every version of the file, and this partial clone hasn’t got {missingText} yet. They come from the remote in one download first.</p>
        {#if failed}<p class="failed" role="alert">The download failed: {failed}</p>{/if}
        <div class="actions">
          {#if downloading}
            <span class="busy" role="status"><Busy /> Downloading {ask.missing.length.toLocaleString()} versions…</span>
            <button class="btn secondary" onclick={stop}>Stop</button>
          {:else}
            <button class="btn secondary" onclick={onClose}>Not now</button>
            <button class="btn primary" onclick={downloadAndBlame}>Download and blame</button>
          {/if}
        </div>
      </div>
    {:else if changes}
      <!-- What changed (#1080): the version against the one before, what it took out struck
           through where it was. + and − say which, not colour alone. -->
      <table class="changes" class:wrap={wrap.on}>
        <tbody>
          {#each changes as row, k (k)}
            {const toks = $derived(row.at < 0 ? undefined : newest ? tokens[row.at] : older?.tokens[row.at])}
            <tr class={row.kind} {@attach arrived && k === firstChange ? toChange(newest ? home : (older?.at ?? -1)) : undefined}>
              <td class="sign" aria-hidden="true">{row.kind === 'add' ? '+' : row.kind === 'del' ? '−' : ''}</td>
              <td class="num">{row.num || ''}</td>
              <td class="code"
                >{#if row.kind === 'del'}<span class="visually-hidden">Taken out:&nbsp;</span>{row.text}{:else if toks}{#each toks as t, j (j)}<span class={t.cls}>{t.text}</span>{/each}{:else}{row.text}{/if}</td
              >
            </tr>
          {/each}
        </tbody>
      </table>
    {:else if !newest}
      {#if !older}
        <Loading />
      {:else if older.kind === 'missing'}
        <!-- A partial clone without this version (#1083): the versions the track needs come in
             one download, as blame asks for its own. -->
        <div class="ask" role="group" aria-label="Download the file’s versions?">
          <p>This version of <span class="mono">{file}</span> hasn’t been downloaded to this partial clone. The versions the track needs come from the remote in one download.</p>
          {#if trackFailed}<p class="failed" role="alert">The download failed: {trackFailed}</p>{/if}
          <div class="actions">
            {#if trackDownloading}
              <span class="busy" role="status"><Busy /> Downloading…</span>
            {:else}
              <button class="btn primary" onclick={downloadTrack}>Download the versions</button>
            {/if}
          </div>
        </div>
      {:else if older.kind !== 'text'}
        <p class="no-text" role="status">
          {older.kind === 'binary' || older.kind === 'image'
            ? 'Not text at this version: the file was binary.'
            : older.kind === 'large'
              ? 'Too big to show at this version.'
              : older.kind === 'missing'
                ? 'This version hasn’t been downloaded to this clone.'
                : 'The file isn’t at this version.'}
        </p>
      {:else}
        <!-- An older version: its text, the lines it changed, and once the handle has settled,
             who wrote each line (#1079). -->
        {#if !olderBlame && older.at === at}<p class="reading" role="status">Reading who wrote each line…</p>{:else if way === 'age'}{@render ageKey()}{/if}
        <table class:wrap={wrap.on} class:dim={older.at !== at}>
          <tbody>
            {#each older.lines as text, i (i)}
              {const changed = $derived(older.changed.has(i))}
              {const b = $derived(olderBlame?.[i])}
              <tr data-line={i + 1} class={way === 'age' ? 'age-' + ageOf(b) : ''} class:changed={changed && way !== 'age'} class:start={!!b && (i === 0 || olderBlame?.[i - 1]?.commit !== b.commit)} {@attach stepped && i === older.first ? toChange(older.at) : undefined}>
                {#if b}{@render gutter(b, i === 0 || olderBlame?.[i - 1]?.commit !== b.commit, blockAt(olderBlame ?? [], i))}{:else}<td class="gutter"></td>{/if}
                {@render mark(b, i + 1)}
                <td class="num">{i + 1}</td>
                <td class="code"
                  >{#if older.tokens[i]}{#each older.tokens[i] as t, k (k)}<span class={t.cls}>{t.text}</span>{/each}{:else}{text}{/if}</td
                >
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}
    {:else if !lines}
      <Loading />
    {:else}
      {#if way === 'age' && steps.length > 1}{@render ageKey()}{/if}
      <table class:wrap={wrap.on}>
        <tbody>
          {#each lines as l, i (i)}
            {const start = $derived(i === 0 || lines[i - 1].commit !== l.commit)}
            <tr
              data-line={i + 1}
              class:start
              class:at={i + 1 === line}
              class={way === 'age' ? 'age-' + ageOf(l) : ''}
              class:changed={arrived && way !== 'age' && newestChanged.has(i)}
              {@attach i + 1 === line ? scrollHere : arrived && i === newestFirst ? toChange(at) : undefined}
            >
              {@render gutter(l, start, start ? blockAt(lines, i) : null)}
              {@render mark(l, i + 1)}
              <td class="num">{i + 1}</td>
              <td class="code"
                >{#if tokens[i]}{#each tokens[i] as t, k (k)}<span class={t.cls}>{t.text}</span>{/each}{:else}{l.line}{/if}</td
              >
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
    {#if passed}
      {const by = $derived(passed.by)}
      <div class="picked passed" role="status">
        {#if by}
          <span
            >Line {passed.line} was {passed.added ? 'added' : 'last changed'} by {by.commit.slice(0, 7)}, “{by.summary}”, {by.author}, {formatTime(by.time)}. That commit is skipped, {passed.added
              ? 'but there’s no earlier line to credit.'
              : 'so the line is credited to who had it before.'}</span
          >
          <button class="btn sm" onclick={() => onReveal(by.commit)}>Show in graph</button>
        {:else if passed.problem}
          <span>{passed.problem}</span>
        {:else}
          <span>Finding the commit skipped at line {passed.line}…</span>
        {/if}
        <button class="btn sm quiet icon" onclick={() => (passed = null)} aria-label="Dismiss"><Icon name="close" size={12} /></button>
      </div>
    {:else if picked && canRewind && !block}
      <div class="picked" role="group" aria-label="Lines selected">
        <span>{picked.from === picked.to ? 'Line ' + picked.from : 'Lines ' + picked.from + ' to ' + picked.to}</span>
        <button class="btn sm" onclick={() => picked && rewind(picked.from, picked.to)}><Icon name="history" size={13} />Rewind these lines</button>
      </div>
    {/if}
  </div>
  {#if block}
    <BlockPanel from={block.from} to={block.to} versions={block.versions} problem={block.problem} fileVersions={steps.filter((s) => s.id).length} skipped={skipping ? steps.filter((s) => s.skipped).map((s) => s.id) : []} onShow={showAt} onClose={() => (block = null)} {onReveal} onRestore={askLines} />
  {/if}
  </div>
</div>

{#if asking}
  <RestoreDialog file={target} commit={asking.commit} lines={asking.lines} plan={asking.plan} busy={restoring} problem={restoreProblem} onRestore={restoreAsked} onClose={() => (asking = null)} />
{/if}

<style>
  .blame {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }

  .spacer {
    flex: 1;
  }

  /* The code, and beside it a block's history when one is rewound (#1081). */
  .split {
    display: flex;
    flex: 1;
    min-height: 0;
  }

  .body {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: auto;
  }

  /* Lines selected: the way to rewind them, at the foot of what shows. */
  .picked {
    position: sticky;
    bottom: 0;
    left: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 12px;
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink);
    background: var(--paper-warm);
    border-top: 1px solid var(--paper-edge);
  }

  /* A blame block's own way to rewind it, quiet until its row is pointed at or tabbed to. */
  .rewind {
    flex: none;
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    margin-left: 4px;
    padding: 0;
    border: 0;
    border-radius: var(--r-sm);
    background: none;
    color: var(--ink-mute);
    cursor: pointer;
    opacity: 0;
  }

  tr:hover .rewind,
  .rewind:focus-visible {
    opacity: 1;
  }

  .rewind:hover {
    color: var(--link);
  }

  .ask {
    display: flex;
    flex-direction: column;
    gap: 10px;
    max-width: 560px;
    margin: 32px auto;
    padding: 18px 20px;
    border: 1px solid var(--paper-edge);
    border-radius: 10px;
    background: var(--paper);
    color: var(--ink);
  }

  .ask h2 {
    margin: 0;
    font-size: calc(19px * var(--ui-scale));
    font-weight: 400;
  }

  .ask p {
    margin: 0;
    font-size: calc(14px * var(--ui-scale));
    line-height: 1.5;
    color: var(--ink-soft);
  }

  .ask .failed {
    color: var(--danger);
  }

  .ask .actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
  }

  .ask .busy {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-right: auto;
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink-mute);
  }

  table {
    border-collapse: collapse;
    font-size: calc(13px * var(--ui-scale));
    line-height: 1.6;
  }

  tr.start td {
    border-top: 1px dotted var(--paper-edge);
  }

  tr.at td {
    background: var(--highlight);
  }

  /* What the step shown changed (#1078). */
  tr.changed td.code,
  tr.changed td.num {
    background: color-mix(in srgb, var(--accent) 8%, transparent);
  }

  /* While the next step is read, the last one stays, faded, rather than blanking. */
  table.dim {
    opacity: 0.55;
  }

  /* How old (#1080): rose for what changed here and lately, sepia for a while back, nothing
     for older. The key says which is which in words. The washes are light enough for code to
     hold 4.5:1 on them, and a bar at the line's start tells the steps apart by its width as
     well as its colour (#1137). */
  tr.age-now td.code,
  tr.age-now td.num,
  .swatch.age-now {
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }

  tr.age-now td.num,
  .swatch.age-now {
    box-shadow: inset 4px 0 0 var(--accent);
  }

  tr.age-recent td.code,
  tr.age-recent td.num,
  .swatch.age-recent {
    background: color-mix(in srgb, var(--accent) 8%, transparent);
  }

  tr.age-recent td.num,
  .swatch.age-recent {
    box-shadow: inset 2px 0 0 var(--accent);
  }

  tr.age-while td.code,
  tr.age-while td.num,
  .swatch.age-while {
    background: color-mix(in srgb, var(--accent-c) 8%, transparent);
  }

  tr.age-while td.num,
  .swatch.age-while {
    box-shadow: inset 2px 0 0 color-mix(in srgb, var(--accent-c) 70%, transparent);
  }

  .swatch {
    display: inline-block;
    width: 12px;
    height: 12px;
    margin-right: 6px;
    vertical-align: -1px;
    border-radius: var(--r-xs, 2px);
  }

  .swatch.age-old {
    border: 1px solid var(--paper-edge);
    box-sizing: border-box;
  }

  .key {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    margin: 0;
    padding: 4px 12px;
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-soft);
    background: var(--paper-warm);
  }

  /* What changed: + and − in their own column, what was taken out struck through. */
  table.changes .sign {
    width: 18px;
    text-align: center;
    user-select: none;
  }

  table.changes tr.add td {
    background: color-mix(in srgb, var(--accent) 8%, transparent);
  }

  table.changes tr.add .sign {
    color: var(--link);
  }

  table.changes tr.del td {
    background: color-mix(in srgb, var(--ink) 6%, transparent);
  }

  table.changes tr.del .code {
    color: var(--ink-mute);
    text-decoration: line-through;
  }

  table.changes tr.del .sign {
    color: var(--ink-mute);
  }

  /* After a restore: what it did, and Undo. */
  .restored {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 10px;
    margin: 0;
    padding: 6px 16px;
    border-bottom: 1px dashed var(--paper-edge);
    background: color-mix(in srgb, var(--success) 12%, var(--paper));
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink);
  }

  .restored span {
    flex: 1 1 auto;
  }

  .restored.problem {
    background: var(--paper-warm);
  }

  .passed span {
    flex: 0 1 auto;
    min-width: 0;
  }

  .passed .btn {
    flex: none;
  }

  /* Marks for lines a skipped commit had a part in, in a column of their own by the number. */
  .mark-cell {
    padding: 0 2px;
    background: var(--paper-warm);
    white-space: nowrap;
  }

  .skip-mark {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    padding: 0;
    border: 0;
    border-radius: var(--r-sm);
    background: none;
    color: var(--accent-a);
    cursor: pointer;
  }

  .skip-mark.added {
    color: var(--ink-mute);
  }

  .skip-mark:hover,
  .skip-mark[aria-expanded='true'] {
    background: var(--selected);
  }

  .reading {
    position: sticky;
    top: 0;
    z-index: 1;
    margin: 0;
    padding: 4px 12px;
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-mute);
    background: var(--paper-warm);
  }

  .no-text {
    margin: 32px auto;
    max-width: 560px;
    font-size: calc(14px * var(--ui-scale));
    color: var(--ink-mute);
    text-align: center;
  }

  td {
    padding: 0 8px;
    vertical-align: top;
    white-space: pre;
  }

  /* Each commit's lines carry its lane colour, as in the graph. */
  .gutter {
    width: 340px;
    max-width: 340px;
    border-left: 3px solid transparent;
    background: var(--paper-warm);
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: calc(13px * var(--ui-scale));
  }

  /* A long name gives up its width: the date is what's being looked for. */
  .who-when {
    display: flex;
    align-items: baseline;
    width: 320px;
  }

  .sha {
    flex: none;
    padding: 0;
    background: none;
    border: none;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--accent-a);
  }

  .sha:hover:not(:disabled) {
    background: none;
    color: var(--link);
  }

  .who {
    flex: 1;
    min-width: 0;
    margin: 0 6px;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .who.before {
    font-style: italic;
    color: var(--ink-mute);
  }

  .when {
    flex: none;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
  }

  .num {
    font-size: calc(13px * var(--code-scale));
    text-align: right;
    color: var(--ink-faint);
    user-select: none;
  }

  .code {
    font-family: var(--font-code);
    font-size: calc(13px * var(--code-scale));
    tab-size: 4;
  }

  /* Wrapped lines keep the gutter and line number on their first visual line. */
  table.wrap {
    width: 100%;
  }

  .wrap .code {
    width: 100%;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .muted {
    color: var(--ink-mute);
  }

</style>
