<script lang="ts" module>
  import type { SectionId } from './settingsIndex'

  // The section shown last, so Settings opens where it was left, until the app restarts.
  let remembered: SectionId = 'look'
</script>

<script lang="ts">
  // The settings panel, in sections down the left. The app's own settings are saved to the local
  // settings file (ADR 0005), a repository's to its git config (ADR 0009).
  import { ChooseFile, ChooseFolder, GitDiffAlgorithm, Preferences, RepoPreferences, SetPreference, SetRepoPreference } from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
  import { commands } from './commands.svelte'
  import * as app from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/models.js'
  import { errorText } from './errors'
  import { gitConfig } from './gitconfig/config.svelte'
  import { session } from './session.svelte'
  import { prefs } from './prefs.svelte'
  import { CODE_SIZE } from './codeSize'
  import { BUNDLED_NAME, BUNDLED_UI_FONTS, bundledFont, fontNameOK, installed, isNamed, systemName, type FontKind } from './fonts'
  import { theme } from './theme.svelte'
  import { CODE_FAMILIES, familyOf, groundAttribute, type CodeGround } from './codeTheme'
  import { UI_THEMES, codeFamilyFor, uiThemeOf } from './uiTheme'
  import { EXPERIMENTS } from './graph/views'
  import Icon from './ui/Icon.svelte'
  import Modal from './ui/Modal.svelte'
  import { update } from './update.svelte'
  import Loading from './ui/Loading.svelte'
  import LinksSettings from './links/LinksSettings.svelte'
  import PushingSettings from './PushingSettings.svelte'
  import HelpRulesSettings from './HelpRulesSettings.svelte'
  import { trailerCare } from './filters/careDialog.svelte'
  import { SECTIONS, searchSettings } from './settingsIndex'
  import { tick, untrack } from 'svelte'

  let { onClose }: { onClose: () => void } = $props()

  let p = $state<app.Preferences | null>(null)

  /** The few-option choices, as segmented controls: the same shape as the diff's Unified / Split. */
  const THEMES = [
    { value: '', label: 'System', title: 'Follow the operating system' },
    { value: 'light', label: 'Light', title: 'Ink Paper' },
    { value: 'dark', label: 'Dark', title: 'Ink Parchment' },
  ]
  const TEXT_SIZES = [
    { value: '100', label: 'Default', title: 'The text as it comes' },
    { value: '112', label: 'Larger', title: 'Text and the graph’s rows at 112%' },
    { value: '125', label: 'Largest', title: 'Text and the graph’s rows at 125%' },
  ]
  /** The code's ground (#1131): the window's theme, or one version whatever it is. */
  const GROUNDS = [
    { value: '', label: 'Follow the app', title: 'The light version in a light window, the dark one in a dark window' },
    { value: 'dark', label: 'Always dark', title: 'The dark version, even in a light window' },
    { value: 'light', label: 'Always light', title: 'The light version, even in a dark window' },
  ]
  const DENSITIES = [
    { value: '', label: 'Timeline', title: 'Two lines per commit, with authors' },
    { value: 'compact', label: 'Compact', title: 'One line per commit' },
  ]

  /** Arrow keys move along a segmented control and choose as they go, as a radio group does. */
  function pick<T extends { value: string }>(e: KeyboardEvent, options: T[], current: string, choose: (v: string) => void) {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const i = Math.max(0, options.findIndex((o) => o.value === current))
    const next = options[(i + step + options.length) % options.length]
    choose(next.value)
    const buttons = (e.currentTarget as HTMLElement).closest('.segmented')?.querySelectorAll('button')
    buttons?.[(i + step + options.length) % options.length]?.focus()
  }
  let initialGit = ''
  let error = $state('')
  let restartNote = $state(false)

  // This repository's own settings (ADR 0009), when a repository tab is active. Patterns are
  // edited as text, comma or space separated.
  const repoPath = session.activeTab?.path ?? ''
  const repoName = session.activeTab?.name ?? ''
  const KIND_LABELS: Record<string, { label: string; hint: string }> = {
    trunk: { label: 'Trunk', hint: 'The main line' },
    release: { label: 'Release', hint: 'Releases in progress' },
    environment: { label: 'Environment', hint: 'Deploy branches such as staging' },
    docs: { label: 'Docs', hint: 'Published sites such as gh-pages' },
    bot: { label: 'Bot', hint: 'Branches a bot opens' },
    feature: { label: 'Feature', hint: 'Work in progress' },
    bug: { label: 'Bug', hint: 'Fixes in progress' },
  }
  /** The repository's settings, with no kinds as an empty list. */
  type RepoPrefs = Omit<app.RepoPreferences, 'kinds'> & { kinds: app.KindPatterns[] }
  let repo = $state<RepoPrefs | null>(null)
  let kindText = $state<Record<string, string>>({})
  let hideText = $state('')
  let botText = $state('')

  // Author patterns can hold spaces ("Release Bot"), so only a comma or a new line parts them.
  const splitAuthors = (text: string) =>
    text
      .split(/[,\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)

  const splitPatterns = (text: string) => text.split(/[\s,]+/).filter(Boolean)
  const joinPatterns = (list: string[]) => list.join(', ')
  const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])

  // Long parts fold (#1098): the seven kinds' pattern boxes, and the languages read as code.
  let kindsOpen = $state(false)
  let helpRulesOpen = $state(false)
  let langsOpen = $state(false)
  const listAnd = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)
  /** "7 kinds, Feature changed": how many, and which no longer match their defaults. */
  const kindsSummary = $derived.by(() => {
    if (!repo) return ''
    const changed = repo.kinds.filter((k) => !sameList(splitPatterns(kindText[k.kind] ?? ''), k.defaults ?? [])).map((k) => KIND_LABELS[k.kind]?.label ?? k.kind)
    return `${repo.kinds.length} kinds, ${changed.length ? `${listAnd(changed)} changed` : 'none changed'}`
  })

  // Something can send the user to a box here, such as Open in editor with no editor named
  // (#1236): Settings opens at its section, with the cursor in it and a line saying why.
  const sentTo = commands.settingsAt
  commands.settingsAt = null
  if (sentTo && SECTIONS.some((s) => s.id === sentTo.section)) remembered = sentTo.section as SectionId
  let section = $state<SectionId>(remembered)
  function show(id: SectionId) {
    section = id
    remembered = id
    query = ''
  }

  // Search (#1097): every matching setting, from any section, each under its section's name.
  let query = $state('')
  let searchBox = $state<HTMLInputElement | null>(null)
  const searching = $derived(query.trim() !== '')
  const found = $derived(searchSettings(query))
  const foundIn = (id: SectionId) => found.filter((f) => f.section === id).length
  /** Whether a row shows: always, unless a search leaves it out. */
  const shows = (id: string) => !searching || found.some((f) => f.id === id)
  /** The sections on the right: the one chosen, or every one a search finds something in. */
  const paneSections = $derived<SectionId[]>(searching ? SECTIONS.filter((s) => foundIn(s.id) > 0).map((s) => s.id) : [section])
  // The box has the focus when the panel opens, after the panel takes it: the search, or the box
  // the user was sent to.
  let focusFirst = sentTo?.box ?? ''
  $effect(() => {
    if (!searchBox) return
    const box = focusFirst ? document.getElementById(focusFirst) : null
    focusFirst = ''
    ;(box ?? searchBox).focus()
  })

  /** Escape clears a search; with none, it goes on to close the panel. */
  function searchKey(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !query) return
    e.preventDefault()
    e.stopPropagation()
    query = ''
  }

  /** Where the shown section's settings are kept, under its title. */
  const keptLine = $derived.by(() => {
    const local = repoPath ? `${repoName}’s git config` : 'the open repository’s git config'
    switch (section) {
      case 'repo':
        return `Kept in ${local}`
      case 'links':
        return repoPath ? `Each link is kept in ${local} or your global one` : 'Kept in your global git config'
      case 'pushing':
        return repoPath ? `Kept in ${local} or your global one, as you choose` : 'Kept in your global git config'
      case 'views':
        return 'Kept on this computer · experimental'
      default:
        return 'Kept on this computer'
    }
  })

  $effect(() => {
    if (!repoPath) return
    void RepoPreferences(repoPath)
      .then((res) => {
        const kinds = res.kinds ?? []
        repo = { ...res, kinds }
        kindText = Object.fromEntries(kinds.map((k) => [k.kind, joinPatterns(k.patterns ?? [])]))
        hideText = joinPatterns(res.hide ?? [])
        botText = joinPatterns(res.botAuthors ?? [])
        savedRepo = Object.fromEntries(REPO_FIELDS.map((f) => [f, copy(repoValue(f))])) as Record<RepoField, unknown>
      })
      .catch((e) => (error = errorText(e)))
  })

  function repoToSave(r: RepoPrefs): app.RepoPreferences {
    return ({
      ...r,
      kinds: r.kinds.map((k) => {
        const patterns = splitPatterns(kindText[k.kind] ?? '')
        return { ...k, patterns, custom: !sameList(patterns, k.defaults ?? []) }
      }),
      hide: splitPatterns(hideText),
      botAuthors: splitAuthors(botText),
    })
  }

  /** The line diff the active repository's git config names, for "As git does". */
  let gitAlgorithm = $state('')
  $effect(() => {
    if (!repoPath) return
    void GitDiffAlgorithm(repoPath)
      .then((a) => (gitAlgorithm = a))
      .catch(() => {})
  })
  const ALGORITHMS = [
    { value: 'myers', label: 'Myers' },
    { value: 'minimal', label: 'Minimal' },
    { value: 'patience', label: 'Patience' },
    { value: 'histogram', label: 'Histogram' },
  ]

  $effect(() => {
    void Preferences()
      .then((res) => {
        p = res
        saved = copy(res)
        initialGit = res.gitPath
      })
      .catch((e) => (error = errorText(e)))
  })

  async function chooseGit() {
    const f = await ChooseFile('Choose the git executable')
    if (f) setApp('gitPath', f, 'Git executable')
  }

  async function chooseCloneDir() {
    const d = await ChooseFolder('Folder to clone repositories into')
    if (d) setApp('cloneDir', d, 'Clone into')
  }

  // Other apps (#1236): the editor and terminal, each a command line that names its program.
  type CommandField = 'editorCommand' | 'terminalCommand'
  const COMMAND_LABEL: Record<CommandField, string> = { editorCommand: 'Editor', terminalCommand: 'Terminal' }
  /** Editors whose command lines are known, to fill the box with. */
  const EDITORS = [
    { name: 'VS Code', command: 'code -g {file}:{line}' },
    { name: 'Sublime Text', command: 'subl {file}:{line}' },
    { name: 'Zed', command: 'zed {file}:{line}' },
    { name: 'IntelliJ IDEA', command: 'idea --line {line} {file}' },
  ]
  /** Puts a program chosen in a file dialog at the head of a command, keeping what follows it. */
  async function chooseProgram(field: CommandField) {
    const f = await ChooseFile(field === 'editorCommand' ? 'Choose your editor' : 'Choose your terminal')
    if (!f || !p) return
    const rest = (p[field] ?? '').trim().replace(/^("[^"]*"|'[^']*'|\S+)\s*/, '')
    const args = rest || (field === 'editorCommand' ? '{file}' : '')
    setApp(field, args ? `"${f}" ${args}` : `"${f}"`, COMMAND_LABEL[field])
  }

  // Saved as you go (#1096): each change saves its own setting, and only that one, since other
  // parts of the app change settings while the panel is open. Saves go one after another.
  type AppField = 'theme' | 'uiTheme' | 'graphDensity' | 'experimentalViews' | 'updateChecks' | 'gitPath' | 'cloneDir' | 'editorCommand' | 'terminalCommand' | 'zoom' | 'textSize' | 'codeSize' | 'uiFont' | 'codeFont' | 'codeTheme' | 'codeGround' | 'forgeColors' | 'diffAlgorithm' | 'diffRibbon' | 'diffMoves' | 'diffCode' | 'diffHideFormatting' | 'helpMarks'
  const REPO_FIELDS = ['kinds', 'hide', 'botAuthors', 'cleanupOnPull', 'syncNotes'] as const
  type RepoField = (typeof REPO_FIELDS)[number]

  const copy = <T,>(x: T): T => (x === undefined ? x : JSON.parse(JSON.stringify(x)))
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

  /** What's saved, to compare a change with, put back on an error, and undo to. */
  let saved: app.Preferences | null = null
  let savedRepo: Record<RepoField, unknown> | null = null
  /** The line at the foot: what was saved last, and how to undo it. */
  let status = $state<{ text: string; undo?: () => void } | null>(sentTo?.note ? { text: sentTo.note } : null)
  /** Why a setting didn't save, by its field ("repo." before a repository's). */
  let rowError = $state<Record<string, string>>({})
  let queue: Promise<unknown> = Promise.resolve()
  const inTurn = (job: () => Promise<void>) => (queue = queue.then(job, job))

  function setApp<K extends AppField>(field: K, value: app.Preferences[K], label: string, undoing = false) {
    if (!p) return
    p[field] = value
    void saveApp(field, label, undoing)
  }

  // A box you type in keeps what was typed when it fails to save, and asks for a fix (#1108):
  // switches and choices go back to what's saved, with nothing typed to lose.
  const BOXES: Record<string, { label: string; section: SectionId; box: () => string }> = {
    gitPath: { label: 'Git executable', section: 'git', box: () => 'git-path' },
    cloneDir: { label: 'Clone into', section: 'git', box: () => 'clone-dir' },
    editorCommand: { label: 'Editor', section: 'apps', box: () => 'editor-command' },
    terminalCommand: { label: 'Terminal', section: 'apps', box: () => 'terminal-command' },
    uiFont: { label: 'Interface font', section: 'look', box: () => 'uiFont-name' },
    codeFont: { label: 'Code font', section: 'look', box: () => 'codeFont-name' },
    'repo.hide': { label: 'Hidden branches', section: 'repo', box: () => 'hidden-box' },
    'repo.botAuthors': { label: 'Bot authors', section: 'repo', box: () => 'bot-authors-box' },
    // The first kind whose patterns aren't the ones saved.
    'repo.kinds': {
      label: 'Branch kinds',
      section: 'repo',
      box: () => {
        const was = (savedRepo?.kinds ?? {}) as Record<string, string>
        const k = repo?.kinds.find((x) => (kindText[x.kind] ?? '') !== (was[x.kind] ?? '')) ?? repo?.kinds[0]
        return `kind-${k?.kind}`
      },
    },
  }

  // The interface and code fonts (#1118): the bundled one, the system's, or Another font…, which
  // shows a box for its name. A name is checked when it's saved, and kept even when it's missing.
  type FontField = 'uiFont' | 'codeFont'
  const FONT_LABEL: Record<FontField, string> = { uiFont: 'Interface font', codeFont: 'Code font' }
  /** Another font… chosen, before a name is typed. */
  let fontOther = $state<Record<FontField, boolean>>({ uiFont: false, codeFont: false })
  /** What each font's name box holds. */
  let fontNames = $state<Record<FontField, string>>({ uiFont: '', codeFont: '' })
  /** Whether this computer has the named font: unknown until it's checked. */
  let fontFound = $state<Record<FontField, boolean | undefined>>({ uiFont: undefined, codeFont: undefined })
  /** The system's fonts' names, where they can be told. */
  let systemNames = $state<Record<FontKind, string>>({ ui: '', code: '' })
  void systemName('ui').then((n) => (systemNames.ui = n))
  void systemName('code').then((n) => (systemNames.code = n))
  const fontKind = (f: FontField): FontKind => (f === 'uiFont' ? 'ui' : 'code')
  const fontPick = (f: FontField) => (p && isNamed(p[f], fontKind(f))) || fontOther[f] ? 'other' : (p?.[f] ?? '')

  async function checkFont(f: FontField, name: string) {
    fontFound[f] = undefined
    if (!fontNameOK(name)) return
    const has = await installed(name)
    if (p?.[f] === name) fontFound[f] = has
  }
  // What's saved, or put back by Undo, shows in the box and is checked. Each font has its own
  // watch, so choosing Another font… for one doesn't close the other's box.
  for (const f of ['uiFont', 'codeFont'] as const) {
    $effect(() => {
      const v = p?.[f] ?? ''
      untrack(() => {
        if (isNamed(v, fontKind(f))) {
          fontNames[f] = v
          void checkFont(f, v)
        } else {
          fontOther[f] = false
          fontFound[f] = undefined
        }
      })
    })
  }

  async function pickFont(f: FontField, choice: string) {
    if (choice !== 'other') {
      setApp(f, choice, FONT_LABEL[f])
      return
    }
    fontOther[f] = true
    await tick()
    document.getElementById(`${f}-name`)?.focus()
    nameFont(f)
  }
  /** Saves the name in a font's box, when there is one and it isn't what's there already. */
  function nameFont(f: FontField) {
    const name = fontNames[f].trim()
    if (!p || !name || (name === p[f] && !rowError[f])) return
    setApp(f, name, FONT_LABEL[f])
  }

  /** Brings a box that didn't save into view and gives it the focus, to be put right. */
  async function askToFix(key: string) {
    const b = BOXES[key]
    if (key === 'repo.kinds') kindsOpen = true
    await tick()
    // Another section, or a search that leaves it out: back to its own section.
    if (!document.getElementById(b.box())) {
      show(b.section)
      await tick()
    }
    document.getElementById(b.box())?.focus()
  }

  // Trailer care and the shortcuts open over Settings, which waits beneath at its section (#1099).
  // Git Config is a tab, not a panel: shown from anywhere, Trailer care's link to it included,
  // it takes Settings away, as the panel would otherwise cover it.
  let onConfigTab = session.active === session.configTabId
  $effect(() => {
    const now = session.active === session.configTabId
    if (now && !onConfigTab) void close()
    onConfigTab = now
  })

  /** Whether the last close stopped to ask for a box to be fixed: closing again closes. */
  let closeAsked = false
  /** What each box last failed to save, so the same text isn't tried again on leaving or closing. */
  const failed: Record<string, string> = {}
  /** Whether a box holds text that has already failed to save, and is waiting for a fix. */
  const stillFailing = (key: string, value: unknown) => !!rowError[key] && failed[key] === JSON.stringify(value)
  function boxFailed(key: string, value: unknown) {
    failed[key] = JSON.stringify(value)
    closeAsked = false
    void askToFix(key)
  }

  function saveApp(field: AppField, label: string, undoing = false) {
    // Back to what's saved: nothing to save, and nothing wrong.
    if (p && saved && same(saved[field], p[field])) delete rowError[field]
    if (!p || !saved || same(saved[field], p[field]) || stillFailing(field, p[field])) return
    const before = copy(saved[field])
    return inTurn(async () => {
      if (!p || !saved) return
      const sent = copy(p[field])
      try {
        // A snapshot: a change made while this one saves mustn't alter what's sent.
        await SetPreference($state.snapshot(p) as app.Preferences, field)
        ;(saved as unknown as Record<AppField, unknown>)[field] = copy(p[field])
        delete rowError[field]
        applySaved()
        if (field === 'gitPath') restartNote = saved.gitPath !== initialGit
        status = undoing ? { text: `${label}: put back.` } : { text: `${label}: saved.`, undo: () => setApp(field, before as app.Preferences[typeof field], label, true) }
      } catch (e) {
        rowError[field] = errorText(e)
        if (BOXES[field]) boxFailed(field, sent)
        else (p as unknown as Record<AppField, unknown>)[field] = copy(saved[field])
      }
    })
  }

  // The fonts and sizes (#1119): a sample of each in use, and Use defaults for all four, with one
  // Undo for them together.
  /** The sample's diff: each line's kind, and its text in parts, some with a syntax colour. */
  const SAMPLE_DIFF: { kind: string; parts: [string, string][] }[] = [
    { kind: 'hunk', parts: [['', '@@ -12,6 +12,7 @@ func Calibrate(g *Gauge) {']] },
    { kind: '', parts: [['', '  '], ['keyword', 'if'], ['', ' g.Offset == '], ['number', '0'], ['', ' {']] },
    { kind: 'del', parts: [['', '-   '], ['keyword', 'return'], ['', ' ErrDrift']] },
    { kind: 'add', parts: [['', '+   '], ['keyword', 'return'], ['', ' g.Reset('], ['string', '"spring run"'], ['', ')']] },
    { kind: '', parts: [['', '  }']] },
  ]
  const LOOK_DEFAULTS = { uiTheme: '', textSize: 100, codeSize: CODE_SIZE.default, uiFont: '', codeFont: '', codeTheme: '', codeGround: '' }
  type LookField = keyof typeof LOOK_DEFAULTS
  const LOOK_FIELDS = Object.keys(LOOK_DEFAULTS) as LookField[]
  const sizeName = (size: number) => TEXT_SIZES.find((t) => t.value === String(size || 100))?.label ?? 'Default'
  /** The font a row's text is in: the bundled one stands in for a named font that's missing. */
  function fontInUse(f: FontField, kind: FontKind): string {
    const v = p?.[f] ?? ''
    if (v === '') return defaultFont(kind)
    if (v === 'system') return systemNames[kind] || 'the system’s'
    if (bundledFont(kind, v)) return v
    return fontFound[f] === false ? defaultFont(kind) : v
  }
  /** The code colours in use (#1131): the family, and whether its dark version is drawn now. */
  /** The default font for a row: the theme's for the interface (#1148). */
  const defaultFont = (kind: FontKind) => (kind === 'ui' ? uiThemeOf(p?.uiTheme ?? '').font : BUNDLED_NAME.code)
  /** The code colours in use: the family chosen, or the theme's own (#1148). */
  const codeInUse = $derived(codeFamilyFor(p?.codeTheme ?? '', p?.uiTheme ?? ''))
  const codeFamily = $derived(familyOf(codeInUse))
  const codeDark = $derived((groundAttribute(codeInUse, (p?.codeGround ?? '') as CodeGround) || theme.resolved) === 'dark')
  /** The Code colours chips: Match the theme first, then each family, Ink by name ('ink'). */
  const codeChoices = $derived([
    { value: '', name: 'Match the theme', note: familyOf(uiThemeOf(p?.uiTheme ?? '').code).name, family: familyOf(uiThemeOf(p?.uiTheme ?? '').code) },
    ...CODE_FAMILIES.map((f) => ({ value: f.id || 'ink', name: f.name, note: f.adjusted ? 'adjusted for contrast' : '', family: f })),
  ])
  const groundHint = $derived.by(() => {
    if (!codeFamily.versions.light) return `${codeFamily.name} has no light version, so it stays dark.`
    if (p?.codeGround === 'dark') return `Always dark keeps code on ${codeFamily.versions.dark}, even in a light window.`
    if (p?.codeGround === 'light') return `Always light keeps code on ${codeFamily.versions.light}, even in a dark window.`
    return 'The light version in a light window and the dark one in a dark window.'
  })
  /** Whether the fonts, sizes and code colours are as they come, as the panel shows them. */
  const lookDefault = $derived(!!p && LOOK_FIELDS.every((f) => same(p![f] || LOOK_DEFAULTS[f], LOOK_DEFAULTS[f])) && !fontOther.uiFont && !fontOther.codeFont)

  /** Sets several Look settings at once, saving each that changes, with one Undo for them all. */
  function setLook(values: Partial<Record<LookField, unknown>>, label: string, undoing = false) {
    if (!p || !saved) return
    const fields = LOOK_FIELDS.filter((f) => f in values)
    const before: Partial<Record<LookField, unknown>> = {}
    for (const f of fields) {
      ;(p as unknown as Record<LookField, unknown>)[f] = copy(values[f])
      if (f === 'uiFont' || f === 'codeFont') fontOther[f] = false
      // An empty value is the default, as the panel reads it (lookDefault).
      if (same(saved[f] || LOOK_DEFAULTS[f], values[f] || LOOK_DEFAULTS[f])) delete rowError[f]
      else before[f] = copy(saved[f])
    }
    const changing = fields.filter((f) => f in before)
    if (!changing.length) return
    void inTurn(async () => {
      if (!p || !saved) return
      const done: Partial<Record<LookField, unknown>> = {}
      for (const f of changing) {
        try {
          await SetPreference($state.snapshot(p) as app.Preferences, f)
          ;(saved as unknown as Record<LookField, unknown>)[f] = copy(p[f])
          delete rowError[f]
          done[f] = before[f]
        } catch (e) {
          rowError[f] = errorText(e)
          ;(p as unknown as Record<LookField, unknown>)[f] = copy(saved[f])
        }
      }
      applySaved()
      if (!Object.keys(done).length) return
      status = undoing ? { text: `${label}: put back.` } : { text: `${label}: defaults in use.`, undo: () => setLook(done, label, true) }
    })
  }

  /** Applies what's saved to the app at once; the git executable waits for a restart. */
  function applySaved() {
    const s = saved
    if (!s) return
    theme.mode = s.theme as typeof theme.mode
    prefs.uiTheme = s.uiTheme ?? ''
    theme.density = s.graphDensity === 'compact' ? 'compact' : 'comfortable'
    theme.experimental = s.experimentalViews ?? []
    // A view switched off stops showing: the graph goes back to its rows.
    if (!theme.experimental.includes(theme.savedView)) theme.savedView = ''
    update.checksOn = s.updateChecks
    prefs.zoom = s.zoom
    prefs.textSize = s.textSize || 100
    prefs.codeSize = s.codeSize || CODE_SIZE.default
    prefs.uiFont = s.uiFont ?? ''
    prefs.codeFont = s.codeFont ?? ''
    prefs.codeTheme = s.codeTheme ?? ''
    prefs.codeGround = (s.codeGround ?? '') as CodeGround
    prefs.cloneDir = s.cloneDir
    prefs.editorCommand = s.editorCommand ?? ''
    prefs.forgeColors = s.forgeColors
    prefs.diffRibbon = s.diffRibbon
    prefs.diffAlgorithm = s.diffAlgorithm
    prefs.diffMoves = s.diffMoves
    prefs.diffCode = s.diffCode
    prefs.diffHideFormatting = s.diffHideFormatting
    prefs.helpMarks = s.helpMarks ?? true
    prefs.apply()
  }

  /** A repository setting as the panel holds it: patterns as their text. */
  function repoValue(f: RepoField): unknown {
    if (f === 'hide') return hideText
    if (f === 'botAuthors') return botText
    if (f === 'kinds') return { ...kindText }
    return repo?.[f]
  }

  function setRepoValue(f: RepoField, v: unknown) {
    if (f === 'hide') hideText = v as string
    else if (f === 'botAuthors') botText = v as string
    else if (f === 'kinds') kindText = { ...(v as Record<string, string>) }
    else if (repo) repo[f] = v as boolean
  }

  function setRepo(f: RepoField, v: unknown, label: string, undoing = false) {
    setRepoValue(f, v)
    void saveRepo(f, label, undoing)
  }

  function saveRepo(field: RepoField, label: string, undoing = false) {
    clearTimeout(typing[field])
    if (repo && savedRepo && same(savedRepo[field], repoValue(field))) delete rowError[`repo.${field}`]
    if (!repo || !savedRepo || same(savedRepo[field], repoValue(field)) || stillFailing(`repo.${field}`, repoValue(field))) return
    const before = copy(savedRepo[field])
    return inTurn(async () => {
      if (!repo || !savedRepo) return
      const value = copy(repoValue(field))
      try {
        await SetRepoPreference(repoPath, repoToSave(repo), field)
        savedRepo[field] = value
        delete rowError[`repo.${field}`]
        status = undoing ? { text: `${label}: put back.` } : { text: `${label}: saved.`, undo: () => setRepo(field, before, label, true) }
      } catch (e) {
        rowError[`repo.${field}`] = errorText(e)
        if (BOXES[`repo.${field}`]) boxFailed(`repo.${field}`, value)
        else setRepoValue(field, copy(savedRepo[field]))
      }
    })
  }

  // A pattern box also saves a moment after typing stops, as well as when it's left.
  const typing: Partial<Record<RepoField, ReturnType<typeof setTimeout>>> = {}
  function typed(field: RepoField, label: string) {
    clearTimeout(typing[field])
    typing[field] = setTimeout(() => void saveRepo(field, label), 1000)
  }

  /**
   * Closes the panel, saving a box that's still being typed in. A box that won't save stops it
   * once, to be fixed; closing again keeps what's saved. Says whether the panel closed.
   */
  async function close(): Promise<boolean> {
    void saveApp('gitPath', 'Git executable')
    void saveApp('cloneDir', 'Clone into')
    void saveApp('editorCommand', 'Editor')
    void saveApp('terminalCommand', 'Terminal')
    if (fontPick('uiFont') === 'other') nameFont('uiFont')
    if (fontPick('codeFont') === 'other') nameFont('codeFont')
    for (const [f, label] of [
      ['hide', 'Hidden branches'],
      ['botAuthors', 'Bot authors'],
      ['kinds', 'Branch kinds'],
    ] as const)
      void saveRepo(f, label)
    await queue
    const unsaved = Object.keys(BOXES).find((k) => rowError[k])
    if (unsaved && !closeAsked) {
      closeAsked = true
      status = { text: `${BOXES[unsaved].label}: not saved. Fix it, or close again to keep what’s saved.` }
      await askToFix(unsaved)
      return false
    }
    onClose()
    return true
  }
</script>

<Modal title="Settings" appTitle eyebrow="make it yours" width={1040} onClose={close}>
  {#if !p}
    {#if error}<p class="muted">{error}</p>{:else}<Loading />{/if}
  {:else}
    <div class="body">
      <div class="settings">
        <nav aria-label="Settings sections">
          <label class="search">
            <Icon name="search" size={14} />
            <input type="search" bind:this={searchBox} bind:value={query} onkeydown={searchKey} placeholder="Search settings" aria-label="Search settings" spellcheck="false" autocomplete="off" />
          </label>
          {#each SECTIONS as s (s.id)}
            {const n = $derived(foundIn(s.id))}
            <button type="button" class={[searching && n === 0 && 'empty']} aria-current={!searching && section === s.id ? 'page' : undefined} onclick={() => show(s.id)}
              >{s.label}{#if searching}<span class="count" aria-label="{n} found">{n || ''}</span>{/if}</button
            >
          {/each}
        </nav>

        <div class="pane">
          <header class="pane-head">
            {#if searching}
              <h3>Settings matching “{query.trim()}”</h3>
              <p class="kept">{found.length === 1 ? '1 setting' : `${found.length} settings`}</p>
            {:else}
              <h3 class="app-title">{SECTIONS.find((s) => s.id === section)?.label}</h3>
              <p class="kept">{keptLine}</p>
            {/if}
          </header>

          {#if searching && found.length === 0}
            <p class="none"><span class="hand">nothing here</span>No setting matches that. Try a word for what it does, such as dark, push or folder.</p>
          {/if}

          {#each paneSections as sec (sec)}
          {#if searching}<h4 class="group">{SECTIONS.find((s) => s.id === sec)?.label}</h4>{/if}
          {#if sec === 'look'}
            {#if shows('uiTheme')}
            <div class="setting stack">
              <span class="what"
                ><span class="name" id="ui-theme-label">Theme</span><span class="hint" id="ui-theme-hint">The look of the whole window: its colours, font and shapes. Each has a light and a dark version.</span></span
              >
              <div class="families themes" role="group" aria-labelledby="ui-theme-label" aria-describedby="ui-theme-hint">
                {#each UI_THEMES as t (t.id)}
                  {const on = $derived((p.uiTheme ?? '') === t.id)}
                  <button type="button" class="family" aria-pressed={on} title={t.line} onclick={() => setApp('uiTheme', t.id, 'Theme')}>
                    <span class="swatch" aria-hidden="true" style:background={`linear-gradient(90deg, ${t.swatch.light[0]} 0 50%, ${t.swatch.dark[0]} 50% 100%)`}
                      >{#each [t.swatch.light[1], t.swatch.light[2], t.swatch.dark[1], t.swatch.dark[2]] as c, i (i)}<i style:background={c}></i>{/each}</span
                    >
                    <span class="family-name">{t.name}</span>
                    <span class="family-note">{t.line}</span>
                  </button>
                {/each}
              </div>
              {@render problem('uiTheme')}
            </div>
            {/if}
            {#if shows('theme')}
            <div class="setting">
              <span class="what"><span class="name" id="theme-label">Light or dark</span></span>
              <div class="segmented" role="group" aria-labelledby="theme-label">
                {#each THEMES as t (t.value)}
                  <button type="button" aria-pressed={p.theme === t.value} tabindex={p.theme === t.value ? 0 : -1} title={t.title} onclick={() => setApp('theme', t.value, 'Light or dark')} onkeydown={(e) => pick(e, THEMES, p?.theme ?? '', (v) => setApp('theme', v, 'Light or dark'))}
                    >{t.label}</button
                  >
                {/each}
              </div>
              {@render problem('theme')}
            </div>
            {/if}
            {#if shows('zoom')}
            <label class="setting">
              <span class="what"><span class="name">Zoom</span><span class="hint">Scales the whole app.</span></span>
              <span class="control"><span class="mono">{p.zoom}%</span><input type="range" min="80" max="150" step="5" bind:value={p.zoom} onchange={() => saveApp('zoom', 'Zoom')} aria-valuetext="{p.zoom} percent" aria-label="Zoom" /></span>
              {@render problem('zoom')}
            </label>
            {/if}
            {#if shows('textSize')}
            <div class="setting">
              <span class="what"
                ><span class="name" id="text-size-label">Interface text</span><span class="hint" id="text-size-hint">Menus, the sidebar, dialogs, commit messages and the graph. Only the letters, and the rows they sit in, grow; Zoom scales everything.</span></span
              >
              <div class="segmented" role="group" aria-labelledby="text-size-label" aria-describedby="text-size-hint">
                {#each TEXT_SIZES as t (t.value)}
                  {const on = $derived(String(p.textSize || 100) === t.value)}
                  <button type="button" aria-pressed={on} tabindex={on ? 0 : -1} title={t.title} onclick={() => setApp('textSize', Number(t.value), 'Interface text')} onkeydown={(e) => pick(e, TEXT_SIZES, String(p?.textSize || 100), (v) => setApp('textSize', Number(v), 'Interface text'))}
                    >{t.label}</button
                  >
                {/each}
              </div>
              {@render problem('textSize')}
              {@render fontChoice('uiFont', 'ui', 'Interface font')}
            </div>
            {/if}
            {#if shows('codeSize')}
            {const code = $derived(p.codeSize || CODE_SIZE.default)}
            <div class="setting">
              <span class="what"
                ><span class="name" id="code-size-label">Code text</span><span class="hint" id="code-size-hint">File contents: diffs, blame, the conflict tool, patches and the Git config editor.</span></span
              >
              <div class="segmented stepper" role="group" aria-labelledby="code-size-label" aria-describedby="code-size-hint">
                <button type="button" aria-label="Smaller code text" title="Smaller" disabled={code <= CODE_SIZE.min} onclick={() => setApp('codeSize', code - 1, 'Code text')}><Icon name="minus" size={14} /></button>
                <span class="mono size">{code} px</span>
                <button type="button" aria-label="Larger code text" title="Larger" disabled={code >= CODE_SIZE.max} onclick={() => setApp('codeSize', code + 1, 'Code text')}><Icon name="plus" size={14} /></button>
              </div>
              {@render problem('codeSize')}
              {@render fontChoice('codeFont', 'code', 'Code font')}
            </div>
            {/if}
            {#if shows('codeTheme')}
            <div class="setting stack">
              <span class="what"
                ><span class="name" id="code-theme-label">Code colours</span><span class="hint" id="code-theme-hint">The colours of file contents, apart from the window’s theme. Each family has a light and a dark version where it was made with both.</span></span
              >
              <div class="families" role="group" aria-labelledby="code-theme-label" aria-describedby="code-theme-hint">
                {#each codeChoices as c (c.value)}
                  {const f = $derived(c.family)}
                  {const on = $derived((p.codeTheme ?? '') === c.value)}
                  {const sw = $derived(f.swatch.dark)}
                  <button type="button" class="family" aria-pressed={on} title={f.versions.light ? `${f.versions.light} and ${f.versions.dark}` : f.versions.dark} onclick={() => setApp('codeTheme', c.value, 'Code colours')}>
                    <span class="swatch" aria-hidden="true" style:background={f.swatch.light ? `linear-gradient(90deg, ${f.swatch.light.ground} 0 50%, ${sw.ground} 50% 100%)` : sw.ground}
                      >{#each [sw.keyword, sw.string, sw.func, sw.number] as k, i (i)}<i style:background={k}></i>{/each}</span
                    >
                    <span class="family-name">{c.name}</span>
                    {#if c.note}<span class="family-note">{c.note}</span>{/if}
                  </button>
                {/each}
              </div>
              {@render problem('codeTheme')}
            </div>
            <div class="setting">
              <span class="what"><span class="name" id="code-ground-label">Ground</span><span class="hint" id="code-ground-hint">{groundHint}</span></span>
              <div class="segmented" role="group" aria-labelledby="code-ground-label" aria-describedby="code-ground-hint">
                {#each GROUNDS as g (g.value)}
                  {const current = $derived(p.codeGround ?? '')}
                  <button type="button" aria-pressed={current === g.value} tabindex={current === g.value ? 0 : -1} title={g.title} disabled={!codeFamily.versions.light} onclick={() => setApp('codeGround', g.value, 'Ground')} onkeydown={(e) => pick(e, GROUNDS, p?.codeGround ?? '', (v) => setApp('codeGround', v, 'Ground'))}
                    >{g.label}</button
                  >
                {/each}
              </div>
              {@render problem('codeGround')}
            </div>
            {/if}
            {#if shows('textSize') || shows('codeSize') || shows('codeTheme')}
            <div class="sample-row">
              <div class="sample" role="group" aria-label="Sample of the fonts, sizes and code colours">
                <div class="sample-ui" data-testid="sample-ui">
                  <span class="sample-meta">Interface · {fontInUse('uiFont', 'ui')}, {sizeName(p.textSize)}</span>
                  <span class="sample-subject">Calibrate the tide gauge before the spring run</span>
                  <span class="sample-body">Readings drifted 4cm on the north pier. This resets the offset and logs why.</span>
                  <span class="sample-who"><span class="sample-avatar" aria-hidden="true">SL</span>Sarah Lind · <span class="sample-hash">3f9c2e1</span></span>
                </div>
                <div class="sample-code code-ground" data-testid="sample-code">
                  <span class="sample-meta">Code · {codeDark ? codeFamily.versions.dark : (codeFamily.versions.light ?? codeFamily.versions.dark)}, {fontInUse('codeFont', 'code')}, {p.codeSize || CODE_SIZE.default} px</span>
                  <div class="sample-lines">
                    {#each SAMPLE_DIFF as line, i (i)}
                      <span class={line.kind}
                        >{#each line.parts as [tok, text], j (j)}{#if tok}<span class="tok-{tok}">{text}</span>{:else}{text}{/if}{/each}</span
                      >
                    {/each}
                  </div>
                </div>
              </div>
              <button type="button" class="btn quiet defaults" disabled={lookDefault} onclick={() => setLook(LOOK_DEFAULTS, 'Theme, fonts, sizes and code colours')}>Use defaults</button>
            </div>
            {/if}
            {#if shows('density')}
            <div class="setting">
              <span class="what"
                ><span class="name"><span id="density-label">Commit graph</span>{@render where('the graph’s view menu')}</span><span class="hint">Timeline gives each day a line and authors beside their commits; Compact is one commit to a line.</span></span
              >
              <div class="segmented" role="group" aria-labelledby="density-label">
                {#each DENSITIES as d (d.value)}
                  <button type="button" aria-pressed={p.graphDensity === d.value} tabindex={p.graphDensity === d.value ? 0 : -1} title={d.title} onclick={() => setApp('graphDensity', d.value, 'Commit graph')} onkeydown={(e) => pick(e, DENSITIES, p?.graphDensity ?? '', (v) => setApp('graphDensity', v, 'Commit graph'))}
                    >{d.label}</button
                  >
                {/each}
              </div>
              {@render problem('graphDensity')}
            </div>
            {/if}
            {#if shows('helpMarks')}
            {@render toggle('help-marks', 'Mark commits that say a tool helped', 'A spark in a ring on the graph’s rows, where a commit names an AI tool. Commits without it may have had help too; they just don’t say. The commit panel always lists what a commit says.', () => p?.helpMarks !== false, (v) => setApp('helpMarks', v, 'Help marks'), false, 'helpMarks')}
            {/if}
            {#if shows('forge')}
            {@render toggle('forge-colors', 'Forge marks in their brands’ colours', 'GitHub, GitLab and the like, on the Remotes panel.', () => !!p?.forgeColors, (v) => setApp('forgeColors', v, 'Forge marks'), false, 'forgeColors')}
            {/if}
          {:else if sec === 'diffs'}
            {#if shows('diffCode')}
            {@render toggle(
              'diff-code',
              'Read code to compare it',
              p.diffCode ? 'Changes are found token by token, with formatting and renames told apart. Off compares whole lines, as git does.' : 'Off: every diff compares whole lines, as git does.',
              () => !!p?.diffCode,
              (v) => setApp('diffCode', v, 'Read code to compare it'),
              false,
              'diffCode',
              'each diff',
            )}
            <div class="langs">
              <p class="hint">
                Read as code, with nothing to download:
                <button type="button" class="more" aria-expanded={langsOpen} aria-controls="langs-list" onclick={() => (langsOpen = !langsOpen)}>{(p.languages ?? []).length} languages</button>. Other files get the line diff.
              </p>
              {#if langsOpen}
                <div class="lang-list" id="langs-list" role="list" aria-label="Languages read as code">
                  {#each p.languages ?? [] as l (l)}<span class="lang" role="listitem">{l}</span>{/each}
                </div>
              {/if}
            </div>
            {/if}
            {#if shows('diffFormat')}
            {@render toggle('diff-format', 'Hide formatting-only changes', 'Whitespace, line breaks and how a value is written. Diffs you stage from show them anyway.', () => !!p?.diffHideFormatting, (v) => setApp('diffHideFormatting', v, 'Hide formatting-only changes'), !p.diffCode, 'diffHideFormatting', 'each diff')}
            {/if}
            {#if shows('moves')}
            {@render toggle('diff-moves', 'Find moved code', 'A block that moved shows once, as a move, instead of a deletion and an addition.', () => !!p?.diffMoves, (v) => setApp('diffMoves', v, 'Find moved code'), false, 'diffMoves')}
            {/if}
            {#if shows('ribbon')}
            {@render toggle('diff-ribbon', 'Ribbon between the sides', 'In the split view, bands join old lines to new ones, and the sides aren’t padded to line up.', () => !!p?.diffRibbon, (v) => setApp('diffRibbon', v, 'Ribbon between the sides'), false, 'diffRibbon')}
            {/if}
            {#if shows('algorithm')}
            <label class="setting">
              <span class="what"
                ><span class="name">Line diff</span><span class="hint"
                  >How lines are matched up, for files not read as code and for the Lines view. Follows <code>diff.algorithm</code> in git config{repoPath
                    ? `, which ${repoName} sets to ${gitAlgorithm || 'nothing, so Myers'}`
                    : ''}, unless you pick one here.</span
                ></span
              >
              <select bind:value={p.diffAlgorithm} onchange={() => saveApp('diffAlgorithm', 'Line diff')} aria-label="Line diff">
                <option value="">As git does ({gitAlgorithm || 'myers'})</option>
                {#each ALGORITHMS as a (a.value)}
                  <option value={a.value}>{a.label}</option>
                {/each}
              </select>
              {@render problem('diffAlgorithm')}
            </label>
            {/if}
          {:else if sec === 'repo'}
            {#if !repoPath}
              <p class="none">No repository is open. Open one to set its hidden branches, branch kinds, bot authors and how its trailers are read.</p>
            {:else if !repo}
              <Loading />
            {:else}
              {#if shows('hidden')}
              <label class="setting">
                <span class="what"><span class="name"><span id="hidden-name">Hidden branches</span>{@render where('each branch’s menu')}</span><span class="hint" id="hidden-hint">Left out of the sidebar and the graph. Patterns, with commas or spaces between them.</span></span>
                <input
                  class="text-box"
                  id="hidden-box"
                  aria-invalid={!!rowError['repo.hide']}
                  bind:value={hideText}
                  oninput={() => typed('hide', 'Hidden branches')}
                  onchange={() => saveRepo('hide', 'Hidden branches')}
                  placeholder="For example wip/*, gh-pages"
                  spellcheck="false"
                  autocomplete="off"
                  aria-labelledby="hidden-name"
                  aria-describedby="hidden-hint"
                />
                {@render problem('repo.hide')}
              </label>
              {/if}
              {#if shows('kinds')}
              <div class="setting">
                <span class="what"><span class="name" id="kinds-name">Branch kinds</span><span class="hint" id="kinds-summary">{kindsSummary}</span></span>
                <button type="button" class="btn quiet" id="kinds-toggle" aria-expanded={kindsOpen} aria-controls="kinds-list" aria-labelledby="kinds-toggle kinds-name" aria-describedby="kinds-summary" onclick={() => (kindsOpen = !kindsOpen)}
                  >{kindsOpen ? 'Done' : 'Change…'}</button
                >
                {#if kindsOpen}
                <div class="kinds" id="kinds-list">
                  <p class="hint">
                    Kinds change how branches look and behave. Patterns match the branch name without the remote, so <code>release/*</code> also matches <code>origin/release/1.4</code>; <code>*</code> matches any run
                    of characters.
                  </p>
                  {#each repo.kinds as k (k.kind)}
                    {const custom = $derived(!sameList(splitPatterns(kindText[k.kind] ?? ''), k.defaults ?? []))}
                    {const kindName = $derived(KIND_LABELS[k.kind]?.label ?? k.kind)}
                    <!-- The label names the box by its for: wrapped round the row, it named the
                         Use defaults button instead, the first control in it. -->
                    <div class="form-field">
                      <span class="kind-label">
                        <label for="kind-{k.kind}">{kindName}</label>
                        <span class="kind-hint">{KIND_LABELS[k.kind]?.hint ?? ''}</span>
                        {#if custom}
                          <button type="button" class="btn sm text" aria-label="Use defaults for {kindName}" onclick={() => setRepo('kinds', { ...kindText, [k.kind]: joinPatterns(k.defaults ?? []) }, 'Branch kinds')}
                            >Use defaults</button
                          >
                        {/if}
                      </span>
                      <input
                        id="kind-{k.kind}"
                        aria-invalid={!!rowError['repo.kinds'] && (kindText[k.kind] ?? '') !== ((savedRepo?.kinds ?? {}) as Record<string, string>)[k.kind]}
                        bind:value={kindText[k.kind]}
                        oninput={() => typed('kinds', 'Branch kinds')}
                        onchange={() => saveRepo('kinds', 'Branch kinds')}
                        placeholder={k.defaults?.length ? '' : 'None by default'}
                        spellcheck="false"
                        autocomplete="off"
                      />
                    </div>
                  {/each}
                </div>
                {/if}
                {@render problem('repo.kinds')}
              </div>
              {/if}
              {#if shows('cleanup')}
              {@render toggle(
                'cleanup',
                'Clean up merged branches after each pull',
                'Deletes a local branch once its upstream is deleted, if it has nothing unpushed. Trunk, Release, Environment and Docs branches, the branch you’re on and worktree branches are always kept. Undo brings them back.',
                () => !!repo?.cleanupOnPull,
                (v) => setRepo('cleanupOnPull', v, 'Clean up merged branches'),
                false,
                'repo.cleanupOnPull',
              )}
              {/if}
              {#if shows('notes')}
              {@render toggle(
                'sync-notes',
                'Sync notes on fetch, pull and push',
                'Brings the remote’s notes in on fetch and pull, and sends yours when you push. Notes that have diverged are left alone, with a note saying so.',
                () => !!repo?.syncNotes,
                (v) => setRepo('syncNotes', v, 'Sync notes'),
                false,
                'repo.syncNotes',
              )}
              {/if}
              {#if shows('bots')}
              <label class="setting">
                <span class="what"
                  ><span class="name" id="bot-authors-name">Bot authors</span><span class="hint" id="bot-authors-hint"
                    >Authors that aren’t people: patterns for a name or email, with commas between them; <code>*</code> matches any run of characters. A name ending in
                    <code>{repo.builtInBotAuthor?.replace('*', '') || '[bot]'}</code> is always a bot. Insights lists what these authors shipped with the dependency updates.</span
                  ></span
                >
                <input
                  class="text-box"
                  id="bot-authors-box"
                  aria-invalid={!!rowError['repo.botAuthors']}
                  bind:value={botText}
                  oninput={() => typed('botAuthors', 'Bot authors')}
                  onchange={() => saveRepo('botAuthors', 'Bot authors')}
                  placeholder="For example Release Bot, *@bots.example.com"
                  spellcheck="false"
                  autocomplete="off"
                  aria-labelledby="bot-authors-name"
                  aria-describedby="bot-authors-hint"
                />
                {@render problem('repo.botAuthors')}
              </label>
              {/if}
              {#if shows('helpRules')}
              <div class="setting">
                <span class="what"><span class="name" id="help-rules-name">AI tools</span><span class="hint" id="help-rules-summary">How the graph’s help mark knows a tool in {repoName}’s commits.</span></span>
                <button type="button" class="btn quiet" id="help-rules-toggle" aria-expanded={helpRulesOpen} aria-controls="help-rules-list" aria-labelledby="help-rules-toggle help-rules-name" aria-describedby="help-rules-summary" onclick={() => (helpRulesOpen = !helpRulesOpen)}
                  >{helpRulesOpen ? 'Done' : 'Change…'}</button
                >
                {#if helpRulesOpen}<HelpRulesSettings repo={repoPath} {repoName} />{/if}
              </div>
              {/if}
              {#if shows('care')}
              <div class="setting">
                <span class="what"
                  ><span class="name">Trailer care</span><span class="hint"
                    >How smart filters read {repoName}’s trailers: a misspelled key read as the right one, two keys read as one, what a key’s values are, and where it shows. Nothing there changes a commit.</span
                  ></span
                >
                <button
                  type="button"
                  class="btn quiet"
                  onclick={() => trailerCare.show(repoPath)}><Icon name="filter" size={14} />Trailer care…</button
                >
              </div>
              {/if}
            {/if}
          {:else if sec === 'links'}
            <LinksSettings
              bare
              active={repoPath}
              onShowConfig={(repo) => {
                void close().then((closed) => {
                  if (closed) void gitConfig.show(repo)
                })
              }}
            />
          {:else if sec === 'pushing'}
            <PushingSettings bare repo={repoPath} />
          {:else if sec === 'keyboard'}
            <div class="setting">
              <span class="what"><span class="name">Keyboard shortcuts</span><span class="hint">Every command in the palette, with its keys. Record new ones for any of them. Ctrl+/ lists them.</span></span>
              <button
                type="button"
                class="btn quiet"
                onclick={() => (commands.keybindingsOpen = true)}><Icon name="keyboard" size={14} />Customize…</button
              >
            </div>
          {:else if sec === 'views'}
            {#each EXPERIMENTS as x (x.id)}
              {#if shows(`view-${x.id}`)}
              {@render toggle(
                `view-${x.id}`,
                x.label,
                x.about,
                () => (p?.experimentalViews ?? []).includes(x.id),
                (on) => {
                  if (!p) return
                  const rest = (p.experimentalViews ?? []).filter((v) => v !== x.id)
                  setApp('experimentalViews', on ? [...rest, x.id] : rest, x.label)
                },
                false,
                'experimentalViews',
              )}
              {/if}
            {/each}
            {#if !searching}
            <p class="hint">Off until you ask. A view you switch on joins the graph’s view menu; the graph still opens in Timeline. These can change or go away between versions.</p>
            {/if}
          {:else if sec === 'apps'}
            {#if shows('editorCommand')}
            <div class="setting stack">
              <label class="what" for="editor-command"
                ><span class="name">Editor</span><span class="hint" id="editor-command-hint"
                  >How <b>Open in editor</b> opens a file: its program, then what it’s given, with <code>{'{file}'}</code> for the file and <code>{'{line}'}</code> for the line. Without <code>{'{file}'}</code>, the file goes last. Empty, files don’t open in an editor.</span
                ></label
              >
              <span class="row">
                <input
                  class="text-box"
                  id="editor-command"
                  aria-label="Editor"
                  aria-invalid={!!rowError.editorCommand}
                  aria-describedby="editor-command-hint"
                  bind:value={p.editorCommand}
                  onchange={() => saveApp('editorCommand', 'Editor')}
                  placeholder={'code -g {file}:{line}'}
                  spellcheck="false"
                  autocomplete="off"
                />
                <button type="button" class="btn quiet" onclick={() => chooseProgram('editorCommand')}><Icon name="folder" size={14} />Choose…</button>
              </span>
              <span class="examples" role="group" aria-label="Fill in the command for">
                <span class="meta">Fill in:</span>
                {#each EDITORS as e (e.name)}
                  <button type="button" class="btn sm text" title={e.command} onclick={() => setApp('editorCommand', e.command, 'Editor')}>{e.name}</button>
                {/each}
              </span>
              {@render problem('editorCommand')}
            </div>
            {/if}
            {#if shows('terminalCommand')}
            <div class="setting stack">
              <label class="what" for="terminal-command"
                ><span class="name">Terminal</span><span class="hint" id="terminal-command-hint"
                  >What <b>Open a terminal here</b> opens. It starts in the repository’s folder; add <code>{'{folder}'}</code> where a terminal wants the folder named.
                  <!-- Windows Terminal's own ends in a full stop, the folder it's given. -->
                  {#if p.terminalDefault}Empty is this system’s own: <code>{p.terminalDefault}</code>{p.terminalDefault.endsWith('.') ? '' : '.'}{:else}No terminal was found on this system, so name one.{/if}</span
                ></label
              >
              <span class="row">
                <input
                  class="text-box"
                  id="terminal-command"
                  aria-label="Terminal"
                  aria-invalid={!!rowError.terminalCommand}
                  aria-describedby="terminal-command-hint"
                  bind:value={p.terminalCommand}
                  onchange={() => saveApp('terminalCommand', 'Terminal')}
                  placeholder={p.terminalDefault}
                  spellcheck="false"
                  autocomplete="off"
                />
                <button type="button" class="btn quiet" onclick={() => chooseProgram('terminalCommand')}><Icon name="folder" size={14} />Choose…</button>
              </span>
              {@render problem('terminalCommand')}
            </div>
            {/if}
            {#if !searching}
            <p class="hint">Neither runs through a shell, and a file never opens in the program your system picks for its kind, which would run a script. The program is the one named here, found on your PATH or by its full path.</p>
            {/if}
          {:else if sec === 'git'}
            {#if shows('gitPath')}
            <label class="setting stack">
              <span class="what"
                ><span class="name">Git executable</span><span class="hint">Empty finds it automatically. In use now: <code>{p.gitInUse || 'none found'}</code>. A change takes effect after restarting Git Revenge.</span></span
              >
              <span class="row">
                <input class="text-box" id="git-path" aria-invalid={!!rowError.gitPath} bind:value={p.gitPath} onchange={() => saveApp('gitPath', 'Git executable')} placeholder={p.gitInUse} aria-label="Git executable" />
                <button type="button" class="btn quiet" onclick={chooseGit}><Icon name="folder" size={14} />Choose…</button>
              </span>
              {#if restartNote}<span class="note" role="status">Saved. Restart Git Revenge to use the new git.</span>{/if}
              {@render problem('gitPath')}
            </label>
            {/if}
            {#if shows('cloneDir')}
            <label class="setting stack">
              <span class="what"><span class="name">Clone into</span><span class="hint">Where new clones go. Empty is the folder of the last repository you opened.</span></span>
              <span class="row">
                <input class="text-box" id="clone-dir" aria-invalid={!!rowError.cloneDir} bind:value={p.cloneDir} onchange={() => saveApp('cloneDir', 'Clone into')} aria-label="Clone into" />
                <button type="button" class="btn quiet" onclick={chooseCloneDir}><Icon name="folder" size={14} />Choose…</button>
              </span>
              {@render problem('cloneDir')}
            </label>
            {/if}
            {#if shows('updates')}
            {@render toggle('updates', 'Check GitHub for a newer version at startup', 'The only request the app makes on its own.', () => !!p?.updateChecks, (v) => setApp('updateChecks', v, 'Check for a newer version'), false, 'updateChecks')}
            {/if}
            {#if shows('gitConfig')}
            <div class="setting">
              <span class="what"><span class="name">Git config</span><span class="hint">Your name, email, aliases and everything else git reads. Opens the Git Config tab.</span></span>
              <button
                type="button"
                class="btn quiet"
                onclick={() => {
                  void close().then((closed) => {
                    if (closed) void gitConfig.show(session.activeTab?.path ?? '')
                  })
                }}><Icon name="gear" size={14} />Edit git config…</button
              >
            </div>
            {/if}
          {/if}
          {/each}
        </div>
      </div>

      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <footer class="saved" role="status">
        <Icon name="check" size={14} />
        <span>{status?.text ?? 'Changes are saved as you make them.'}</span>
        {#if status?.undo}
          {const undo = $derived(status.undo)}
          <button type="button" class="btn sm text" onclick={undo}>Undo</button>
        {/if}
      </footer>
    </div>
  {/if}
</Modal>

<!-- A setting that's on or off: its name and what it does, and the box at the right. Its error
     key, the field's name, shows why a change didn't save. -->
{#snippet toggle(id: string, name: string, hint: string, get: () => boolean, set: (on: boolean) => void, disabled = false, errKey = '', also = '')}
  <label class="setting" for={id}>
    <span class="what"><span class="name"><span id="{id}-name">{name}</span>{#if also}{@render where(also)}{/if}</span><span class="hint" id="{id}-hint">{hint}</span></span>
    <input type="checkbox" {id} checked={get()} {disabled} onchange={(e) => set(e.currentTarget.checked)} aria-labelledby="{id}-name" aria-describedby="{id}-hint" />
    {#if errKey}{@render problem(errKey)}{/if}
  </label>
{/snippet}

<!-- Where else a setting changes, in place (#1098): its lasting default is here. -->
{#snippet where(place: string)}
  <span class="also">also in {place}</span>
{/snippet}

<!-- Why a setting's last change didn't save. -->
{#snippet fontChoice(f: FontField, kind: FontKind, label: string)}
  {const picked = $derived(fontPick(f))}
  <div class="font">
    <label class="font-pick"
      ><span>Font</span>
      <select aria-label={label} value={picked} onchange={(e) => void pickFont(f, e.currentTarget.value)}>
        <option value="">{kind === 'ui' ? `The theme’s (${defaultFont('ui')})` : `${BUNDLED_NAME.code} (default)`}</option>
        {#if kind === 'ui'}
          <optgroup label="Comes with Git Revenge">
            {#each BUNDLED_UI_FONTS as b (b.name)}<option value={b.name}>{b.name}</option>{/each}
          </optgroup>
        {/if}
        <option value="system">The system’s{systemNames[kind] ? ` (${systemNames[kind]})` : ''}</option>
        <option value="other">Another font…</option>
      </select></label
    >
    {#if picked === 'other'}
      <label class="font-name"
        ><span>Font name</span>
        <input id="{f}-name" bind:value={fontNames[f]} onchange={() => nameFont(f)} aria-invalid={!!rowError[f] || fontFound[f] === false} aria-label="{label} name" spellcheck="false" autocomplete="off" /></label
      >
      {#if !rowError[f] && fontFound[f] === true}
        <span class="font-found"><Icon name="check" size={12} />In use</span>
      {:else if !rowError[f] && fontFound[f] === false}
        <p class="font-missing" role="alert">{p?.[f]} isn’t on this computer, so {defaultFont(kind)} stays in use. Install it, or check the spelling.</p>
      {/if}
      {@render problem(f)}
    {/if}
  </div>
{/snippet}

{#snippet problem(key: string)}
  {#if rowError[key]}<span class="form-error row-error" role="alert">{rowError[key]}</span>{/if}
{/snippet}

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  /* The sections down the left, the one shown on the right; each scrolls by itself. */
  .settings {
    display: flex;
    flex-wrap: wrap;
    gap: 0;
    height: min(560px, calc(100 * var(--vh) - 230px));
    min-height: 0;
    border-top: 1px solid var(--paper-edge);
    border-bottom: 1px solid var(--paper-edge);
  }

  nav {
    flex: 1 1 190px;
    max-width: 220px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 12px 10px 12px 0;
    overflow: auto;
    border-right: 1px solid var(--paper-edge);
  }

  nav button {
    padding: 8px 12px;
    border: 0;
    border-radius: var(--r-sm);
    background: none;
    color: var(--ink-soft);
    font: inherit;
    font-size: calc(15px * var(--ui-scale));
    text-align: left;
    cursor: pointer;
  }

  nav button:hover {
    background: var(--wash-hover, color-mix(in srgb, var(--ink) 5%, transparent));
  }

  nav button[aria-current='page'] {
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    color: var(--link-hover, var(--ink));
  }

  /* The search above the sections (#1097). */
  .search {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 10px;
    padding: 6px 10px;
    border: 1px solid var(--paper-edge);
    border-radius: var(--r-sm);
    background: var(--paper);
    color: var(--ink-mute);
  }

  .search:focus-within {
    border-color: var(--link);
    box-shadow: 0 0 0 3px var(--selection);
  }

  .search input {
    flex: 1;
    min-width: 0;
    padding: 2px 0;
    border: 0;
    background: none;
    color: var(--ink);
    font: inherit;
    font-size: calc(14px * var(--ui-scale));
    outline: none;
  }

  /* Escape clears it; the engine's own clear button is in its own colours. */
  .search input::-webkit-search-cancel-button {
    appearance: none;
  }

  nav button {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  nav button.empty {
    color: var(--ink-mute);
    opacity: 0.6;
  }

  .count {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-mute);
  }

  /* While searching, each section's rows under its name. */
  .group {
    margin: 14px 0 0;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    font-weight: 500;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--accent-a);
  }

  .none .hand {
    margin-right: 10px;
    font-family: var(--font-hand);
    font-size: calc(20px * var(--motif-hand-scale) * var(--ui-scale));
    color: var(--accent-c);
  }

  .pane {
    flex: 999 1 420px;
    min-width: 0;
    height: 100%;
    overflow: auto;
    padding: 14px 4px 14px 22px;
    box-sizing: border-box;
  }

  .pane-head {
    margin-bottom: 10px;
  }

  h3 {
    margin: 0;
    font-size: calc(20px * var(--ui-scale));
    font-weight: 500;
  }

  /* Where the section's settings are kept, as the mono meta rows read. */
  .kept {
    margin: 2px 0 0;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--ink-mute);
  }

  /* One setting: what it is on the left, its control on the right, between dashed hairlines. */
  .setting {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 24px;
    padding: 12px 0;
    border-bottom: 1px dashed var(--paper-edge);
  }

  .setting.stack {
    flex-direction: column;
    align-items: stretch;
  }

  /* In a column the row's basis would be a height. */
  .setting.stack .what {
    flex: none;
  }

  /* A row's own boxes, as a form field's are. */
  .setting input:not([type='checkbox'], [type='range']),
  .setting select {
    padding: 7px 10px;
    font-size: calc(14px * var(--ui-scale));
    border-radius: var(--r-sm);
    transition: border-color var(--dur-base);
  }

  .setting input:not([type='checkbox'], [type='range']):focus,
  .setting select:focus {
    border-color: var(--link);
    outline: none;
    box-shadow: 0 0 0 3px var(--selection);
  }

  /* A box that didn't save, kept as typed to be put right (#1108). */
  .setting input[aria-invalid='true'],
  .setting input[aria-invalid='true']:focus {
    border-color: var(--danger);
    box-shadow: 0 0 0 3px var(--danger-wash);
  }

  .what {
    flex: 1 1 260px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .name {
    font-size: calc(15px * var(--ui-scale));
    color: var(--ink);
  }

  .control {
    display: inline-flex;
    align-items: center;
    gap: 10px;
  }

  .mono {
    font-family: var(--font-mono);
    font-size: calc(13px * var(--ui-scale));
  }

  /* The fonts and sizes as they are, side by side: words as the interface draws them, and a diff. */
  .sample-row {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
    padding: 12px 0;
    border-bottom: 1px dashed var(--paper-edge);
  }

  .sample {
    align-self: stretch;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
    gap: 12px;
  }

  .sample-ui,
  .sample-code {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    padding: 12px 14px;
    border-radius: var(--r-md);
  }

  .sample-ui {
    background: var(--paper-warm);
    font-family: var(--font-ui);
  }

  /* On the code ground (#1131), so it shows the code colours as a diff draws them. */
  .sample-code {
    border: 1px solid var(--paper-edge);
  }

  .sample-meta {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ink-mute);
    overflow-wrap: anywhere;
  }

  .sample-subject {
    font-size: calc(15px * var(--ui-scale));
    font-weight: 500;
    color: var(--ink);
  }

  .sample-body,
  .sample-who {
    font-size: calc(14px * var(--ui-scale));
    color: var(--ink-soft);
  }

  .sample-who {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--ink-mute);
  }

  .sample-avatar {
    display: grid;
    place-items: center;
    flex: none;
    width: calc(20px * var(--ui-scale));
    height: calc(20px * var(--ui-scale));
    border-radius: 50%;
    background: var(--chip-0);
    color: var(--paper);
    font-size: calc(12px * var(--ui-scale));
  }

  .sample-hash {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
  }

  .sample-lines {
    display: flex;
    flex-direction: column;
    overflow-x: auto;
    font-family: var(--font-code);
    font-size: calc(13px * var(--code-scale));
    line-height: 1.6;
    white-space: pre;
    color: var(--ink);
  }

  .sample-lines .hunk {
    color: var(--diff-hunk);
  }

  .sample-lines .add {
    background: var(--diff-add-wash);
  }

  .sample-lines .del {
    background: var(--diff-del-wash);
  }

  /* The code colour families (#1131): a chip each, with a swatch of its light and dark grounds
     side by side and four of its syntax colours. Five to a row: with auto-fill, the stacked row
     worked out the grid's height as if every chip sat in one column, and its rows stretched to
     fill it (#1141). */
  .families {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 8px;
  }

  .family {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 10px 12px;
    border: 1px solid var(--paper-edge);
    border-radius: var(--r-md);
    background: var(--paper);
    color: var(--ink);
    font-size: calc(14px * var(--ui-scale));
    cursor: pointer;
    transition:
      border-color var(--dur-quick),
      background var(--dur-quick);
  }

  .family:hover {
    background: var(--wash-hover);
  }

  .family[aria-pressed='true'] {
    border-color: var(--link);
    box-shadow: inset 0 0 0 1px var(--link);
    background: var(--selected);
  }

  .family:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--selection);
  }

  .swatch {
    display: flex;
    gap: 5px;
    padding: 6px 8px;
    border: 1px solid var(--paper-edge);
    border-radius: var(--r-sm);
  }

  /* Some of its author's colours were made lighter or darker to hold 4.5:1 (#1132). */
  .family-note {
    margin-top: -4px;
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-mute);
  }

  .swatch i {
    width: 9px;
    height: 9px;
    border-radius: 50%;
  }

  /* A row's font: its own line under the row, the choice and any name box beside each other. */
  .font {
    flex-basis: 100%;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 16px;
  }

  .font-pick,
  .font-name {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink-mute);
  }

  .font-pick select {
    width: 15rem;
  }

  .font-name input {
    width: 14rem;
  }

  .font-found {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: calc(13px * var(--ui-scale));
    color: var(--success);
  }

  .font-missing {
    flex-basis: 100%;
    margin: 0;
    padding: 8px 12px;
    border-radius: var(--r-sm);
    background: color-mix(in srgb, var(--danger) 12%, transparent);
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink);
  }

  /* − and + around the size, in the segmented control's tray. */
  .stepper button {
    display: inline-flex;
    align-items: center;
    padding: 0 8px;
  }

  .stepper button:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .stepper .size {
    min-width: 6ch;
    text-align: center;
    color: var(--ink);
  }

  .text-box {
    flex: 0 1 300px;
    min-width: 0;
    font-family: var(--font-mono);
    font-size: calc(13px * var(--ui-scale));
  }

  .row {
    display: flex;
    gap: 6px;
  }

  .row input {
    flex: 1;
    min-width: 0;
  }

  /* Known editors' commands, to fill the Editor box with (#1236). */
  .examples {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 14px;
  }

  .hint {
    margin: 0;
    font-size: calc(13px * var(--ui-scale));
    line-height: 1.5;
    color: var(--ink-mute);
  }

  .hint code {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    overflow-wrap: anywhere;
  }

  .none {
    margin: 16px 0;
    font-size: calc(14px * var(--ui-scale));
    color: var(--ink-mute);
  }

  .langs {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 0 0 12px;
    border-bottom: 1px dashed var(--paper-edge);
  }

  .lang-list {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  /* A count that opens to its list, as a link reads. */
  .more {
    padding: 0;
    border: 0;
    background: none;
    color: var(--link);
    font: inherit;
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }

  .more:hover {
    color: var(--link-hover, var(--link));
  }

  /* Where else a setting changes, after its name. */
  .also {
    margin-left: 10px;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--ink-mute);
    white-space: nowrap;
  }

  .lang {
    padding: 2px 8px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--accent-a) 10%, transparent);
    color: var(--accent-a);
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
  }

  .kinds {
    flex-basis: 100%;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .kind-label {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
  }

  .kind-hint {
    flex: 1;
    color: var(--ink-mute);
    font-size: calc(12px * var(--ui-scale));
  }

  .form-field input {
    font-family: var(--font-mono);
    font-size: calc(13px * var(--ui-scale));
  }

  input[type='range'] {
    width: 180px;
    accent-color: var(--accent);
  }

  input[type='checkbox'] {
    flex: none;
    width: 18px;
    height: 18px;
    accent-color: var(--accent);
  }

  /* The foot: what was saved last, and Undo. */
  .saved {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 30px;
    font-size: calc(14px * var(--ui-scale));
    color: var(--ink-soft);
  }

  .saved :global(svg) {
    color: var(--success);
  }

  /* Why a change didn't save, under its row. */
  .row-error {
    flex-basis: 100%;
    margin: 0;
    font-size: calc(13px * var(--ui-scale));
  }

  .muted {
    color: var(--ink-mute);
    font-style: italic;
  }

  .error {
    color: var(--danger);
  }

  .note {
    font-size: calc(13px * var(--ui-scale));
    color: var(--success);
  }
</style>
