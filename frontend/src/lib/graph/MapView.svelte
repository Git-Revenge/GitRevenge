<script lang="ts">
  // An experimental view with no commits in it: a node for each branch and tag, held around
  // the trunk. Size is commits, distance is how long since it moved. It's a way in to the
  // timeline, not a place to work: a node's card opens the timeline on it.
  //
  // It has a second mode, Authors (#816): a node for each person who committed inside the
  // span the rings cover, sized by how many commits and as far out as their last one is old.
  import { BranchMap, BranchMapGroup, MapAuthorAreas, MapAuthorHistory, MapAuthors } from '../../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
  import { kindInfo } from '../branchKinds'
  import { errorText } from '../errors'
  import Stepper from '../ui/Stepper.svelte'
  import Loading from '../ui/Loading.svelte'
  import { initials, LANE_COUNT, laneVar, relativeTime } from './draw'
  import Icon from '../ui/Icon.svelte'
  import {
    AUTHOR_SWITCHES,
    AUTHORS_SCALE,
    authorAreaNodes,
    SWITCH,
    authorBranchNodes,
    authorColor,
    authorNode,
    sharedKey,
    authorsScale,
    authorsSummary,
    DEFAULT_SCALE,
    fittingScale,
    keyShows,
    layout,
    pinKey,
    SCALES,
    showingNodes,
    shownAuthors,
    spanDays,
    widestScale,
    WIP_R,
    wipPlace,
    zoomBy,
    type AuthorArea,
    type MapAuthor,
    type MapNode,
    type OpenBy,
    type Placed,
    type Showing,
    type Who,
  } from './mapLayout'
  import { focusTimelineOn } from '../focusPathItem'

  let {
    path,
    tick,
    onShow,
    onMenu,
    onSummary,
    onAuthor,
    wip,
  }: {
    path: string
    /** Changes when the branches or tags may have: after a reload of the graph. */
    tick: number
    /** Opens the timeline on a node: at its commit, or with `focus` narrowed to its branch. */
    onShow: (node: MapNode, focus: boolean) => void
    /** A right-click on a branch or tag, for its menu. */
    onMenu?: (node: MapNode, x: number, y: number) => void
    /** What the map holds, for the bar: "8 branches · 13 tags". */
    onSummary?: (text: string) => void
    /** Opens the timeline searching for an author, from their card in the Authors mode. */
    onAuthor?: (name: string) => void
    /** The working tree: how many files have changed (null until known), whether its panel is
     * showing, and how to show it. It's drawn against the checked-out branch. */
    wip?: { changes: number | null; active: boolean; open: () => void }
  } = $props()

  interface Data {
    trunk: MapNode
    nodes: MapNode[]
    branches: number
    tags: number
    moreBranches: number
  }
  let data = $state<Data | null>(null)
  let error = $state('')
  let width = $state(0)
  let height = $state(0)
  /** The node whose card shows, by kind and name: a branch and a tag can share a name. */
  let picked = $state('')
  const keyOf = pinKey

  const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`

  let seq = 0
  $effect(() => {
    void tick
    const mine = ++seq
    BranchMap(path)
      .then((res) => {
        if (mine !== seq) return
        data = res as unknown as Data
        error = ''
        if (mode === 'branches' && picked && ![data.trunk, ...data.nodes].some((n) => keyOf(n) === picked)) picked = ''
        // The groups that were open are read again, and one that's gone is forgotten.
        const groups = new Set(data.nodes.filter((n) => n.kind === 'group').map((n) => n.name))
        for (const name of Object.keys(opened)) {
          if (groups.has(name)) void openGroup(name)
          else closeGroup(name)
        }
      })
      .catch((e: unknown) => {
        if (mine !== seq) return
        error = errorText(e)
      })
  })

  let now = $derived.by(() => {
    void data
    return Date.now() / 1000
  })

  // Groups: remote-only branches that share a first path segment are one node, which opens to
  // show them around it. Their commits are only counted when it's opened.
  let opened = $state<Record<string, { nodes: MapNode[]; more: number }>>({})
  let opening = $state('')
  async function openGroup(name: string) {
    opening = name
    try {
      const res = await BranchMapGroup(path, name)
      opened = { ...opened, [name]: { nodes: (res?.nodes ?? []) as unknown as MapNode[], more: res?.more ?? 0 } }
      error = ''
    } catch (e) {
      error = errorText(e)
    } finally {
      if (opening === name) opening = ''
    }
  }
  function closeGroup(name: string) {
    opened = Object.fromEntries(Object.entries(opened).filter(([k]) => k !== name))
  }

  // Which branches show: all, only local ones, or only what's on the remote alone. Kept for
  // each repository.
  const showKey = () => `graph.map.show:${path}`
  function savedShowing(): Showing {
    try {
      const got = localStorage.getItem(showKey())
      return got === 'local' || got === 'remote' ? got : 'all'
    } catch {
      return 'all'
    }
  }
  let showing = $state<Showing>(savedShowing())
  function show(which: Showing) {
    showing = which
    try {
      if (which === 'all') localStorage.removeItem(showKey())
      else localStorage.setItem(showKey(), which)
    } catch {
      // The choice just isn't kept.
    }
  }

  // The mode: branches and tags, or the people who wrote the commits. Kept for each repository.
  type Mode = 'branches' | 'authors'
  /** A choice kept for this repository, under `name`; `fallback` when none is, or it's unknown. */
  function saved<T extends string>(name: string, known: readonly T[], fallback: T): T {
    try {
      const got = localStorage.getItem(`graph.map.${name}:${path}`)
      return known.includes(got as T) ? (got as T) : fallback
    } catch {
      return fallback
    }
  }
  /** Keeps a choice for this repository; the usual one isn't written down. */
  function keep(name: string, value: string, usual: string) {
    try {
      if (value === usual) localStorage.removeItem(`graph.map.${name}:${path}`)
      else localStorage.setItem(`graph.map.${name}:${path}`, value)
    } catch {
      // The choice just isn't kept.
    }
  }
  let mode = $state<Mode>(saved('mode', ['branches', 'authors'], 'branches'))
  function setMode(to: Mode) {
    if (to === mode) return
    mode = to
    picked = ''
    keep('mode', to, 'branches')
  }
  // Who the Authors mode shows: everyone, only people, or only bots. It opens on people: a
  // dependency bot would otherwise be the biggest node most weeks.
  let who = $state<Who>(saved('who', ['everyone', 'people', 'bots'], 'people'))
  function setWho(to: Who) {
    who = to
    keep('who', to, 'people')
  }

  /** What the Authors mode draws (app.AuthorMap in Go), and the span of days it was read for. */
  interface Authors {
    authors: MapAuthor[]
    people: number
    bots: number
    commits: number
    days: number
  }
  let authorData = $state<Authors | null>(null)
  /** The Authors mode is reading: a long history takes a few seconds. */
  let reading = $state(false)
  let shown = $derived(authorData ? shownAuthors(authorData.authors, who) : [])
  let authorOf = $derived(new Map(shown.map((a) => [a.key, a])))

  // An author opens, as a group does: what they worked on stands round them. Any number can
  // be open at once, each with their own, and which are open isn't kept between visits.
  let openAuthors = $state<Record<string, true>>({})
  const isOpen = (key: string) => !!openAuthors[key]
  function toggleAuthor(key: string) {
    if (openAuthors[key]) {
      // A card on something they held goes with it, and so do the folders opened under them.
      if (held.some((n) => n.owner === key && keyOf(n) === picked)) picked = ''
      openAuthors = Object.fromEntries(Object.entries(openAuthors).filter(([k]) => k !== key))
      openFolders = Object.fromEntries(Object.entries(openFolders).filter(([k]) => !k.startsWith(`${key}|`)))
    } else openAuthors = { ...openAuthors, [key]: true }
  }

  // What an author opens into: the branches that hold their commits, or the folders their
  // commits touched. One choice for every open author, so they're compared like with like,
  // kept for each repository.
  let by = $state<OpenBy>(saved('by', ['branch', 'area'], 'branch'))
  function setBy(to: OpenBy) {
    if (to === by) return
    // A card on a branch or a folder has nothing to be about once they're swapped.
    if (held.some((n) => keyOf(n) === picked)) picked = ''
    by = to
    keep('by', to, 'branch')
  }
  /** Whether an author has anything to open into. Anyone on the map has touched a file. */
  const opens = (au: MapAuthor) => by === 'area' || au.trunk > 0 || au.branches.length > 0

  // Folders are read for one author at a time, when they're opened: everyone's would take
  // minutes on a long history. What's been read is kept by the span of days, the author and
  // the folder it's under, and going a folder deeper costs no more git.
  type Areas = { areas: AuthorArea[]; more: number } | 'reading' | 'failed'
  let areaData = $state<Record<string, Areas>>({})
  const areaKey = (author: string, under: string) => `${spanDays(zoom)}|${author}|${under}`
  /** The folders read under an author's folder, or '' for the top; undefined until they are. */
  const areasOf = (author: string, under: string) => {
    const got = areaData[areaKey(author, under)]
    return got && got !== 'reading' && got !== 'failed' ? got : undefined
  }
  /** The folders an author has opened, by their key and the folder's path. */
  let openFolders = $state<Record<string, true>>({})
  const folderOpen = (n: MapNode) => !!openFolders[`${n.owner}|${n.path}`]
  function toggleFolder(n: MapNode) {
    const key = `${n.owner}|${n.path}`
    if (openFolders[key]) {
      // What was open beneath it closes with it.
      if (held.some((h) => h.owner === n.owner && h.path?.startsWith(`${n.path}/`) && keyOf(h) === picked)) picked = ''
      openFolders = Object.fromEntries(Object.entries(openFolders).filter(([k]) => k !== key && !k.startsWith(`${key}/`)))
    } else openFolders = { ...openFolders, [key]: true }
  }
  /** Whether a folder node opens: it has subfolders the author touched. */
  const folderOpens = (n: MapNode) => n.kind === 'folder' && !n.files && (n.folders ?? 0) > 0

  /** An author's folders, and under each open one its own, as far down as they've been read. */
  function areaNodes(au: MapAuthor, under = ''): MapNode[] {
    const got = areasOf(au.key, under)
    if (!got) return []
    const here = authorAreaNodes(au, got.areas, under)
    return [...here, ...here.filter((n) => folderOpens(n) && folderOpen(n)).flatMap((n) => areaNodes(au, n.path))]
  }

  /** What the open authors hold: the trunk and the unmerged branches with commits of theirs,
   * or the folders they worked in. An author who has left the map takes theirs with them. */
  let held = $derived.by(() => {
    if (!data || mode !== 'authors') return []
    const open = shown.filter((a) => openAuthors[a.key])
    return by === 'area' ? open.flatMap((a) => areaNodes(a)) : open.flatMap((a) => authorBranchNodes(a, data!.trunk))
  })

  // Reads what's open and hasn't been read: an author's top folders, and under each open
  // folder its own. A change of span asks again, since the counts are the span's.
  $effect(() => {
    if (mode !== 'authors' || by !== 'area') return
    const days = spanDays(zoom)
    for (const au of shown) {
      if (!openAuthors[au.key]) continue
      const unders = ['', ...Object.keys(openFolders).filter((k) => k.startsWith(`${au.key}|`)).map((k) => k.slice(au.key.length + 1))]
      for (const under of unders) {
        const key = `${days}|${au.key}|${under}`
        if (areaData[key]) continue
        areaData = { ...areaData, [key]: 'reading' }
        // An answer from before a reload is out of date by the time it comes: it's dropped.
        const asked = areaRound
        MapAuthorAreas(path, au.identities as never, days, under)
          .then((res) => {
            if (asked === areaRound) areaData = { ...areaData, [key]: { areas: (res?.areas ?? []) as unknown as AuthorArea[], more: res?.more ?? 0 } }
          })
          .catch(() => {
            if (asked === areaRound) areaData = { ...areaData, [key]: 'failed' }
          })
      }
    }
  })
  /** Counts the reloads, so an answer can tell whether it's still wanted. */
  let areaRound = 0
  $effect(() => {
    // A reload may have brought new commits: what was read before is asked for again.
    void tick
    areaRound++
    areaData = {}
  })
  /** Whether an author's folders are being read, or couldn't be. */
  const areaState = (au: MapAuthor) => {
    const got = areaData[areaKey(au.key, '')]
    return got === 'reading' || got === 'failed' ? got : undefined
  }

  /** The branch or folder the pointer or the focus is on, among what authors hold: the same
   * one under every other open author lights up with it. */
  let pointed = $state('')

  /** The nodes to draw: the map's own and the branches of the groups that are open, less what
   * the switch leaves out; or in the Authors mode, the authors and what the open ones hold. */
  let nodes = $derived(mode === 'authors' ? [...shown.map(authorNode), ...held] : data ? showingNodes([...data.nodes, ...Object.values(opened).flatMap((g) => g.nodes)], showing) : [])

  // Zoom: what the rings mean. All the way in, the map is one week and each ring a day; out,
  // the rings become weeks, then months, then years. The level is kept between visits.
  // The level is kept for each repository: a year-old one and a twenty-year-old one want
  // different scales. Until one is chosen, the map opens at the level that fits most of it.
  // Each mode keeps its own: the zoom that fits a repository's branches often isn't the one
  // that fits its people.
  const zoomKey = (of: Mode = mode) => (of === 'authors' ? `graph.map.zoom.authors:${path}` : `graph.map.zoom:${path}`)
  function savedZoom(of: Mode): number | null {
    try {
      const got = localStorage.getItem(zoomKey(of))
      const n = got === null ? NaN : Number(got)
      return Number.isInteger(n) ? zoomBy(n, 0) : null
    } catch {
      return null
    }
  }
  let chosenZoom = $state(savedZoom('branches'))
  let chosenAuthorZoom = $state(savedZoom('authors'))
  /** As far out as it's worth going: the level that just holds the oldest node. The Authors
   * mode only knows who's inside its span, so it can always look further back. */
  let widest = $derived(mode === 'authors' || !data ? SCALES.length - 1 : widestScale(nodes, now))
  // The level that fits is judged by the map's own nodes: opening a group doesn't change it.
  // In the Authors mode it's two months, or as far out as the trunk's last commit.
  let zoom = $derived(
    mode === 'authors'
      ? (chosenAuthorZoom ?? (data?.trunk.name ? authorsScale(data.trunk.updated, now) : AUTHORS_SCALE))
      : Math.min(widest, chosenZoom ?? (data ? fittingScale(showingNodes(data.nodes, showing), now) : DEFAULT_SCALE)),
  )
  let scale = $derived(SCALES[zoom])
  function zoomTo(level: number) {
    if (level === zoom) return
    if (mode === 'authors') chosenAuthorZoom = level
    else chosenZoom = level
    try {
      localStorage.setItem(zoomKey(), String(level))
    } catch {
      // The level just isn't kept.
    }
  }

  // The Authors mode reads who wrote the commits inside the span the rings cover, again each
  // time the zoom changes it. What's on screen stays until the answer comes.
  let authorSeq = 0
  $effect(() => {
    void tick
    if (mode !== 'authors' || !data?.trunk.name) return
    const days = spanDays(zoom)
    const mine = ++authorSeq
    reading = true
    MapAuthors(path, days)
      .then((res) => {
        if (mine !== authorSeq) return
        authorData = { authors: (res?.authors ?? []) as unknown as MapAuthor[], people: res?.people ?? 0, bots: res?.bots ?? 0, commits: res?.commits ?? 0, days }
        error = ''
        reading = false
        if (picked.startsWith('author:') && !authorData.authors.some((a) => `author:${a.key}` === picked)) picked = ''
      })
      .catch((e: unknown) => {
        if (mine !== authorSeq) return
        error = errorText(e)
        reading = false
      })
  })

  // What the map holds, for the bar above it.
  $effect(() => {
    if (!data) return
    if (mode === 'branches') return onSummary?.(`${plural(data.branches, 'branch', 'branches')} · ${plural(data.tags, 'tag')}`)
    if (!authorData) return onSummary?.('')
    // "60 of 10,339 people" only when people are what's being shown and some were left out.
    const people = who === 'bots' ? authorData.people : shown.filter((a) => !a.bot).length
    onSummary?.(`${authorsSummary(authorData.people, authorData.bots, people)} in ${SCALES[zoom].period}`)
  })

  // An author's card says how much they've written in all, which is read when the card opens:
  // a walk of the whole history, for that one person.
  type History = { authored: number; coAuthored: number; first: number; last: number }
  let histories = $state<Record<string, History | 'reading' | 'failed'>>({})
  /** Counts the reloads, so an answer can tell whether it's still wanted. */
  let historyRound = 0
  $effect(() => {
    // A reload may have brought new commits: what was counted before is asked for again.
    void tick
    historyRound++
    histories = {}
  })
  $effect(() => {
    const au = picked.startsWith('author:') ? authorOf.get(picked.slice('author:'.length)) : undefined
    if (!au || histories[au.key]) return
    const key = au.key
    histories = { ...histories, [key]: 'reading' }
    const asked = historyRound
    MapAuthorHistory(path, au.identities as never)
      .then((res) => {
        if (asked === historyRound) histories = { ...histories, [key]: res as History }
      })
      .catch(() => {
        if (asked === historyRound) histories = { ...histories, [key]: 'failed' }
      })
  })
  /** The wheel zooms a step for each notch: there's nothing here to scroll. */
  let wheeled = 0
  function onWheel(e: WheelEvent) {
    if (!e.deltaY) return
    e.preventDefault()
    wheeled += e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY
    if (Math.abs(wheeled) < 80) return
    zoomTo(zoomBy(zoom, wheeled > 0 ? 1 : -1, widest))
    wheeled = 0
  }
  $effect(() => {
    // Not passive: the wheel is taken.
    stage?.addEventListener('wheel', onWheel, { passive: false })
    return () => stage?.removeEventListener('wheel', onWheel)
  })

  // Pins: a node dragged somewhere stays there, for this repository, until it's let go. They're
  // kept as shares of the stage, measured from its middle, so they hold when the panel resizes.
  const pinsKey = () => `graph.map.pins:${path}`
  function savedPins(): Record<string, { dx: number; dy: number }> {
    try {
      const got: unknown = JSON.parse(localStorage.getItem(pinsKey()) ?? '{}')
      return got && typeof got === 'object' ? (got as Record<string, { dx: number; dy: number }>) : {}
    } catch {
      return {}
    }
  }
  let pinned = $state(savedPins())
  function savePins() {
    try {
      if (Object.keys(pinned).length) localStorage.setItem(pinsKey(), JSON.stringify(pinned))
      else localStorage.removeItem(pinsKey())
    } catch {
      // The pins just aren't kept.
    }
  }
  let unit = $derived(Math.max(1, Math.min(width, height) / 2))
  let pins = $derived(new Map(Object.entries(pinned).map(([key, p]) => [key, { x: width / 2 + p.dx * unit, y: height / 2 + p.dy * unit }])))
  function unpin(key: string) {
    pinned = Object.fromEntries(Object.entries(pinned).filter(([k]) => k !== key))
    savePins()
  }
  /** A drag in progress: which node, where it was pressed, and whether it has moved enough to
   * be a drag and not a click. */
  let drag: { key: string; x: number; y: number; moved: boolean } | null = null
  /** The node a drag just ended on: the click that follows the release isn't a choice of it. */
  let dragged = ''
  function nodeDown(e: PointerEvent, n: Placed) {
    if (e.button !== 0 || n.kind === 'trunk') return
    drag = { key: pinKey(n), x: e.clientX, y: e.clientY, moved: false }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  function nodeMove(e: PointerEvent) {
    if (!drag || !stage) return
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return
    drag.moved = true
    const box = stage.getBoundingClientRect()
    pinned = { ...pinned, [drag.key]: { dx: (e.clientX - box.left - width / 2) / unit, dy: (e.clientY - box.top - height / 2) / unit } }
  }
  function nodeUp() {
    if (drag?.moved) {
      dragged = drag.key
      savePins()
    }
    drag = null
  }

  /** The Authors mode's second row holds two switches, side by side: more room to keep clear. */
  let switches = $derived(mode === 'authors' ? { width: AUTHOR_SWITCHES, height: SWITCH.height } : SWITCH)
  let placed = $derived(data && data.trunk.name && width > 0 && height > 0 ? layout(data.trunk, nodes, width, height, now, scale, pins, switches) : null)
  /** Tab order: the trunk, then the rest, newest first. */
  let ordered = $derived(placed ? [...placed.nodes].sort((a, b) => b.updated - a.updated || a.name.localeCompare(b.name)) : [])
  /** Where each line starts: the branch a tag hangs off, or the trunk. */
  const holderOf = (n: Placed) =>
    (n.parent && placed?.nodes.find((p) => (p.id ?? p.name) === n.parent && (p.kind === 'branch' || p.kind === 'remote' || p.kind === 'group' || p.kind === 'author'))) || placed?.trunk
  /** The oldest tag has no tag before it to count from. */
  let firstTag = $derived.by(() => {
    if (!data || data.nodes.some((n) => n.kind === 'tags')) return ''
    const tags = data.nodes.filter((n) => n.kind === 'tag')
    return tags.length ? tags.reduce((a, b) => (b.updated < a.updated ? b : a)).name : ''
  })

  /** The working tree's mark sits against whatever is checked out; with a detached HEAD, or a
   * checked-out branch that isn't shown, against the trunk. */
  let wipAt = $derived.by(() => {
    // The working tree belongs to a branch: the Authors mode has none to set it against.
    if (!wip || !placed || mode === 'authors') return null
    const head = placed.trunk.head ? placed.trunk : (placed.nodes.find((n) => n.head) ?? placed.trunk)
    return { ...wipPlace(head, placed.trunk, width, height), on: head.name }
  })
  let wipText = $derived(!wip ? '' : wip.changes ? `${plural(wip.changes, 'file')} changed` : wip.changes === 0 ? 'Working tree, clean' : 'Working tree')

  /** A branch wears its kind's colour, or else one of the lanes', the same one each time. */
  function colorOf(n: MapNode): string {
    if (n.kind === 'trunk') return laneVar(0)
    if (n.kind === 'tag' || n.kind === 'tags') return 'var(--accent-c)'
    // A person takes one of the lanes' colours, the same one each time, and never the
    // trunk's; a bot is drawn in the Bot kind's.
    if (n.kind === 'author') return n.bot ? `var(${kindInfo('bot')?.token ?? '--ink-faint'})` : laneVar(1 + authorColor(n.name, LANE_COUNT - 1))
    // What an author holds is tinted with their colour, so a cluster reads as one person's.
    const owner = n.owner ? authorOf.get(n.owner) : undefined
    if (owner) return colorOf(authorNode(owner))
    const kind = kindInfo(n.branchKind)
    if (kind) return `var(${kind.token})`
    let h = 0
    for (const c of n.name) h = (h * 31 + c.charCodeAt(0)) >>> 0
    return laneVar(1 + (h % 5))
  }

  function sizeLine(n: MapNode): string {
    if (n.kind === 'group') return plural(n.branches ?? 0, 'branch', 'branches')
    if (n.kind === 'tags' || n.kind === 'trunk') return plural(n.commits, 'commit')
    if (n.kind === 'tag' || n.kind === 'author') return plural(n.commits, 'commit')
    if (n.landed) return `${n.commits.toLocaleString()} landed`
    return n.commits ? plural(n.commits, 'commit') : `all in ${data?.trunk.name ?? 'the trunk'}`
  }

  /** A folder as its card names it: "frontend/src/", or "the files in frontend/". */
  const folderWords = (n: MapNode) => (n.files ? (n.path ? `the files in ${n.path}/` : 'the files at the top') : `${n.path}/`)

  /** What the card says of a branch, or a folder, as one author's share of it. */
  function aboutHeld(n: MapNode, au: MapAuthor): string {
    const trunk = data?.trunk.name ?? 'the trunk'
    const when = relativeTime(n.updated, now)
    if (n.kind === 'folder') {
      const touched = `${plural(n.commits, 'commit')} of ${au.name}'s in ${scale.period} ${n.commits === 1 ? 'touches' : 'touch'} ${folderWords(n)}`
      return `${touched}. The last was ${when === 'now' ? 'just now' : when}.`
    }
    const theirs = `${plural(n.commits, 'commit')} of ${au.name}'s in ${scale.period}`
    if (n.landed) return `${theirs} ${n.commits === 1 ? 'is' : 'are'} in ${trunk}: landed.`
    const where = n.kind === 'remote' ? ' It’s only on the remote.' : ''
    return `${theirs} ${n.commits === 1 ? 'is' : 'are'} here and not in ${trunk}.${where} The branch last moved ${when === 'now' ? 'just now' : when}.`
  }

  /** How an author's commits in the span split: "12 written, 26 co-authored". Only said when
   * some are co-authored, since otherwise the total says it. */
  function split(au: MapAuthor): string {
    return au.coAuthored ? `: ${au.authored.toLocaleString()} written, ${au.coAuthored.toLocaleString()} co-authored` : ''
  }

  /** What an author's card says of them, and a screen reader hears. */
  function aboutAuthor(au: MapAuthor): string {
    const when = relativeTime(au.updated, now)
    const what = au.bot ? 'A bot. ' : ''
    return `${what}${plural(au.commits, 'commit')} in ${scale.period}${split(au)}. Last commit ${when === 'now' ? 'just now' : when}.`
  }

  /** How much an author has written in all, once it's been read. */
  function inAll(au: MapAuthor): string {
    const h = histories[au.key]
    if (!h || h === 'reading') return 'Counting their whole history…'
    if (h === 'failed') return "Couldn't count their whole history."
    const total = h.authored + h.coAuthored
    const first = h.first ? ` First commit ${relativeTime(h.first, now)}.` : ''
    return `${plural(total, 'commit')} in all${h.coAuthored ? ` (${h.coAuthored.toLocaleString()} co-authored)` : ''}.${first}`
  }

  /** What the card says of a node, and a screen reader hears of it. */
  function about(n: MapNode): string {
    const trunk = data?.trunk.name ?? 'the trunk'
    const when = relativeTime(n.updated, now)
    const moved = `Last moved ${when === 'now' ? 'just now' : when}.`
    if (n.kind === 'author') {
      const au = authorOf.get(n.id ?? '')
      return au ? aboutAuthor(au) : plural(n.commits, 'commit')
    }
    const owner = n.owner ? authorOf.get(n.owner) : undefined
    if (owner) return aboutHeld(n, owner)
    if (n.kind === 'trunk' && mode === 'authors' && authorData) {
      const by = [authorData.people ? plural(authorData.people, 'person', 'people') : '', authorData.bots ? plural(authorData.bots, 'bot') : ''].filter(Boolean).join(' and ')
      return `${plural(n.commits, 'commit')}. ${authorData.commits ? `${authorData.commits.toLocaleString()} of them in ${scale.period}, by ${by}` : `None in ${scale.period}`}. Merges aren't counted.`
    }
    if (n.kind === 'trunk') return `${plural(n.commits, 'commit')}. ${moved}`
    if (n.kind === 'group') {
      const more = opened[n.name]?.more ?? 0
      return `${plural(n.branches ?? 0, 'branch', 'branches')} under ${n.name}, only on the remote. The newest moved ${when === 'now' ? 'just now' : when}.${more ? ` The ${plural(more, 'oldest', 'oldest')} of them ${more === 1 ? "isn't" : "aren't"} shown.` : ''}`
    }
    if (n.kind === 'tags') return `${plural(n.tags ?? 0, 'tag')} older than the ones shown, with ${plural(n.commits, 'commit')} up to the newest of them.`
    if (n.kind === 'tag') return `${plural(n.commits, 'commit')} ${n.name === firstTag ? 'up to it' : 'since the tag before it'}${n.parent ? `, on ${n.parent}` : ''}. ${moved}`
    const where = (n.kind === 'remote' ? 'Only on the remote. ' : '') + (n.stacked && n.parent ? `Stacked on ${n.parent}. ` : '') + (n.worktree ? `Checked out in the worktree at ${n.worktree}. ` : '')
    const own = n.commits ? `${plural(n.commits, 'commit')} that ${n.commits === 1 ? "isn't" : "aren't"} in ${trunk}.` : `Nothing ${trunk} doesn't have: it's merged, or hasn't started.`
    return `${where}${own} ${moved}`
  }

  const shapeOf = (n: MapNode) =>
    n.kind === 'tag' || n.kind === 'tags' ? 'tag' : n.kind === 'remote' ? 'remote' : n.kind === 'branch' && !n.commits ? 'merged' : n.kind === 'author' && n.bot ? 'bot' : n.kind === 'folder' && n.files ? 'files' : n.kind
  /** What a screen reader hears a node called: a branch an author holds is theirs. */
  const spoken = (n: MapNode) => {
    const owner = n.owner ? authorOf.get(n.owner) : undefined
    return owner ? `${n.name}, of ${owner.name}'s` : n.name
  }
  /** What marks where you are: the checked-out branch, or in the Authors mode, you. */
  const hereWords = (n: MapNode) => (n.kind === 'author' ? 'that’s you' : 'you’re here')
  /** Opens a group, or folds it away again. */
  const toggleGroup = (name: string) => (opened[name] ? closeGroup(name) : void openGroup(name))

  /** The card sits beside its node, on whichever side has the room. */
  function cardPlace(n: Placed): string {
    // An author's card holds more: their names, and what they've written in all. So does a
    // folder's: their latest commits in it.
    const w = n.kind === 'author' || n.kind === 'folder' ? 264 : 232
    const tall = n.kind === 'author' || n.kind === 'folder' ? 250 : 150
    const left = n.x + n.r + 14 + w < width ? n.x + n.r + 14 : Math.max(8, n.x - n.r - 14 - w)
    const top = Math.min(Math.max(8, n.y - 30), Math.max(8, height - tall))
    return `left: ${left}px; top: ${top}px; width: ${w}px;`
  }

  function onKey(e: KeyboardEvent) {
    // Plus and minus zoom, as they do a map.
    if (e.key === '+' || e.key === '=' || e.key === '-') {
      e.preventDefault()
      zoomTo(zoomBy(zoom, e.key === '-' ? 1 : -1, widest))
      return
    }
    if (e.key !== 'Escape' || !picked) return
    // Only the card closes, not the screen behind it.
    e.stopPropagation()
    const was = picked
    picked = ''
    stage?.querySelector<HTMLButtonElement>(`[data-node="${CSS.escape(was)}"]`)?.focus()
  }
  let stage = $state<HTMLDivElement>()
</script>

{#snippet nodeButton(n: Placed)}
  {const key = $derived(keyOf(n))}
  {const au = $derived(n.kind === 'author' ? authorOf.get(n.id ?? '') : undefined)}
  <button
    class="node is-{shapeOf(n)}"
    class:picked={picked === key}
    class:quiet={n.kind !== 'trunk' && !n.named}
    class:owned={!!n.owner}
    class:landed={!!n.landed}
    class:echo={!!pointed && sharedKey(n) === pointed}
    data-node={key}
    aria-pressed={picked === key}
    aria-expanded={n.kind === 'author' && au && opens(au) ? isOpen(au.key) : folderOpens(n) ? folderOpen(n) : undefined}
    aria-label="{spoken(n)}{n.head ? (n.kind === 'author' ? ', you' : ', checked out') : ''}. {about(n)}"
    onpointerenter={() => (pointed = sharedKey(n))}
    onpointerleave={() => (pointed = '')}
    onfocus={() => (pointed = sharedKey(n))}
    onblur={() => (pointed = '')}
    style:left="{n.x}px"
    style:top="{n.y}px"
    style:--c={colorOf(n)}
    style:--size="{n.size}px"
    style:--reach="{n.r}px"
    class:pinned={n.pinned}
    onclick={() => {
      // The release at the end of a drag isn't a click on the node.
      if (dragged === key) return void (dragged = '')
      picked = picked === key ? '' : key
    }}
    onpointerdown={(e) => nodeDown(e, n)}
    onpointermove={nodeMove}
    onpointerup={nodeUp}
    onpointercancel={nodeUp}
    ondblclick={() => (n.pinned ? unpin(key) : n.kind === 'group' ? toggleGroup(n.name) : au && opens(au) ? toggleAuthor(au.key) : folderOpens(n) ? toggleFolder(n) : undefined)}
    oncontextmenu={(e) => {
      // A person isn't a commit: there's no menu to give them.
      if (!onMenu || n.kind === 'tags' || n.kind === 'group' || n.kind === 'author' || n.kind === 'folder') return
      e.preventDefault()
      onMenu(n, e.clientX, e.clientY)
    }}
  >
    <span class="shape">
      {#if n.kind === 'trunk'}
        <b>{n.name}</b><span>{plural(n.commits, 'commit')}</span>{#if n.head && mode === 'branches'}<i>you’re here</i>{/if}
      {:else if n.kind === 'group'}
        <b>{(n.branches ?? 0).toLocaleString()}</b>
      {:else if n.kind === 'author' && n.bot}
        <!-- A bot wears the Bot kind's icon where a person has initials, as in the timeline. -->
        {#if n.size >= 20}<Icon name={kindInfo('bot')?.icon ?? 'bot'} size={Math.min(18, Math.round(n.size * 0.55))} />{/if}
      {:else if n.kind === 'author'}
        {#if n.size >= 24}<b>{initials(n.name)}</b>{/if}
      {/if}
    </span>
    {#if n.worktree}<span class="badge" title="Checked out in the worktree at {n.worktree}"><Icon name="worktree" size={12} /></span>{/if}
    {#if n.kind !== 'trunk'}
      <span class="name" class:above={n.above}><b>{n.name}</b><small>{sizeLine(n)}</small>{#if n.head}<i>{hereWords(n)}</i>{/if}</span>
    {/if}
  </button>
  {#if picked === key && n.kind === 'author'}
    <div class="card" style={cardPlace(n)} role="group" aria-label="About {n.name}">
      <b>{n.name}</b>
      <span>{about(n)}</span>
      {#if au}
        <span aria-live="polite">{inAll(au)}</span>
        {#if au.identities.length > 1}
          <!-- Who was folded into this one person: a wrong fold shows here. -->
          <span class="also">
            Counted as one person:
            {#each au.identities as id (id.name + ' ' + id.email)}
              <span class="who"><b>{id.name || 'No name'}</b><span>{id.email}</span><small>{id.commits.toLocaleString()}</small></span>
            {/each}
          </span>
        {/if}
      {/if}
      {#if au && isOpen(au.key) && by === 'branch' && au.moreBranches}
        <span>{plural(au.moreBranches, 'more branch', 'more branches')} of theirs, less recently moved, {au.moreBranches === 1 ? "isn't" : "aren't"} shown.</span>
      {/if}
      {#if au && isOpen(au.key) && by === 'area'}
        {const more = $derived(areasOf(au.key, '')?.more ?? 0)}
        {#if areaState(au) === 'failed'}
          <span role="alert">Couldn't read the folders they worked in.</span>
        {:else if more}
          <span>{plural(more, 'more folder', 'more folders')} of theirs, with fewer commits, {more === 1 ? "isn't" : "aren't"} shown.</span>
        {/if}
      {/if}
      <span class="acts">
        {#if au && opens(au)}
          {const what = $derived(by === 'area' ? 'areas' : 'branches')}
          <button class="btn sm text" disabled={isOpen(au.key) && areaState(au) === 'reading' && by === 'area'} onclick={() => toggleAuthor(au.key)}>
            {!isOpen(au.key) ? `Show their ${what}` : by === 'area' && areaState(au) === 'reading' ? 'Reading their folders…' : `Fold their ${what} away`}
          </button>
        {/if}
        {#if onAuthor}<button class="btn sm text" onclick={() => onAuthor(n.name)}>Search the timeline for them</button>{/if}
        {#if n.pinned}<button class="btn sm text" onclick={() => unpin(key)}>Let it go back to its place</button>{/if}
      </span>
    </div>
  {:else if picked === key && n.kind === 'folder'}
    {const owner = $derived(authorOf.get(n.owner ?? ''))}
    {const under = $derived(owner && !n.files ? areaData[areaKey(owner.key, n.path ?? '')] : undefined)}
    <div class="card" style={cardPlace(n)} role="group" aria-label="About {spoken(n)}">
      <b>{owner?.name ?? ''} in {folderWords(n)}</b>
      <span>{about(n)}</span>
      {#if n.recent?.length}
        <!-- Their latest commits here: each goes to its place in the timeline. -->
        <span class="latest">
          {n.commits > n.recent.length ? `The latest ${n.recent.length}:` : n.recent.length === 1 ? 'The commit:' : 'The commits:'}
          {#each n.recent as c (c.sha)}
            <button class="btn sm text" title="{c.subject}, {relativeTime(c.when, now)}" onclick={() => onShow({ ...n, name: c.subject, commit: c.sha }, false)}>{c.subject}</button>
          {/each}
        </span>
      {/if}
      {#if folderOpen(n) && under && under !== 'reading' && under !== 'failed' && under.more}
        <span>{plural(under.more, 'more folder', 'more folders')} in it, with fewer commits, {under.more === 1 ? "isn't" : "aren't"} shown.</span>
      {/if}
      {#if folderOpen(n) && under === 'failed'}<span role="alert">Couldn't read its folders.</span>{/if}
      <span class="acts">
        {#if folderOpens(n)}
          <button class="btn sm text" disabled={folderOpen(n) && under === 'reading'} onclick={() => toggleFolder(n)}>
            {!folderOpen(n) ? 'Show its folders' : under === 'reading' ? 'Reading its folders…' : 'Fold its folders away'}
          </button>
        {/if}
        <!-- The whole history of the folder, everyone's, not only theirs (#1060). The files at
             the top aren't a folder, so there's nothing to focus on. -->
        {#if !n.files && n.path}<button class="btn sm text" onclick={() => void focusTimelineOn(path, `${n.path}/`)}>Focus the timeline on it</button>{/if}
        {#if n.pinned}<button class="btn sm text" onclick={() => unpin(key)}>Let it go back to its place</button>{/if}
      </span>
    </div>
  {:else if picked === key}
    <div class="card" style={cardPlace(n)} role="group" aria-label="About {spoken(n)}">
      <b>{n.name}</b>
      <span>{about(n)}</span>
      <span class="acts">
        {#if n.kind === 'group'}
          <button class="btn sm text" disabled={opening === n.name} onclick={() => toggleGroup(n.name)}>{opened[n.name] ? 'Fold its branches away' : opening === n.name ? 'Reading its branches…' : 'Show its branches'}</button>
        {:else}
          <button class="btn sm text" onclick={() => onShow(n, false)}>Show it in the timeline</button>
        {/if}
        {#if n.kind === 'branch'}<button class="btn sm text" onclick={() => onShow(n, true)}>Focus the timeline on it</button>{/if}
        {#if n.pinned}<button class="btn sm text" onclick={() => unpin(key)}>Let it go back to its place</button>{/if}
      </span>
    </div>
  {/if}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="map" bind:this={stage} bind:clientWidth={width} bind:clientHeight={height} onkeydown={onKey}>
  {#if error}
    <p class="note" role="alert">Couldn't read {mode === 'authors' && data ? 'who wrote the commits' : 'the branches and tags'}: {error}</p>
  {:else if !data}
    <Loading />
  {:else if !data.trunk.name}
    <p class="note">No branches yet. Make a first commit and the map has something to draw.</p>
  {:else if placed}
    <svg class="under" aria-hidden="true" {width} {height}>
      {#each placed.rings.marks as ring (ring.days)}
        <circle class="ring" cx={placed.rings.cx} cy={placed.rings.cy} r={ring.r} />
      {/each}
      {#each placed.nodes as n (keyOf(n))}
        {const from = $derived(holderOf(n) ?? placed.trunk)}
        <line class:tagline={n.kind === 'tag' || n.kind === 'tags'} class:stackline={n.stacked} class:farline={n.kind === 'remote' || n.kind === 'group'} x1={from.x} y1={from.y} x2={n.x} y2={n.y} stroke={colorOf(n)} />
      {/each}
    </svg>
    <!-- A narrow panel has no room for the rings' names or the key: the nodes come first. -->
    {#if keyShows(width, height)}
    <!-- Each ring's name sits on its ring, along whichever direction is clearest of nodes;
         what's past the last ring is "older". -->
    {const ray = $derived((placed.nameAngle * Math.PI) / 180)}
    {#each placed.rings.marks as ring (ring.days)}
      <span class="ringname" style:left="{placed.rings.cx + Math.cos(ray) * ring.r}px" style:top="{placed.rings.cy + Math.sin(ray) * ring.r}px">{ring.name}</span>
    {/each}
    {const last = $derived(placed.rings.marks[placed.rings.marks.length - 1].r + 30)}
{#if placed.older}
      <!-- What's older than the last ring isn't drawn at this zoom: it's counted here, past the
           last ring, and a click zooms out to bring it in. -->
      <button
        class="tally"
        style:left="{Math.min(width - 54, Math.max(54, placed.rings.cx + Math.cos(ray) * last))}px"
        style:top="{Math.min(height - 16, Math.max(16, placed.rings.cy + Math.sin(ray) * last))}px"
        title="{placed.older.toLocaleString()} {placed.older === 1 ? 'branch or tag is' : 'branches and tags are'} older than the last ring. Zoom out to see {placed.older === 1 ? 'it' : 'them'}."
        onclick={() => zoomTo(zoomBy(zoom, 1, widest))}>{placed.older.toLocaleString()} older</button
      >
    {/if}
    {/if}

    <div class="nodes" role="group" aria-label="{mode === 'authors' ? 'Authors' : 'Branches and tags'} around {data.trunk.name}" aria-busy={mode === 'authors' && reading}>
      {@render nodeButton(placed.trunk)}
      {#each ordered as n (keyOf(n))}
        {@render nodeButton(n)}
      {/each}
    </div>

    {#if mode === 'authors' && (reading || (authorData && !nodes.length))}
      <!-- Under the trunk: what the map is waiting for, or why it has nobody on it. -->
      <p class="word" role="status" style:left="{placed.trunk.x}px" style:top="{placed.trunk.y + placed.trunk.r + 14}px">
        {#if reading}
          Reading who wrote what…
        {:else if who === 'bots'}
          No bots committed in {scale.period}.
        {:else}
          Nobody committed in {scale.period}.{zoom < widest ? ' Zoom out to look further back.' : ''}
        {/if}
      </p>
    {/if}

    {#if keyShows(width, height)}
    {#if wip && wipAt}
      <!-- What isn't a commit yet, against the branch it would be committed to. -->
      <button class="wip" class:dirty={!!wip.changes} class:picked={wip.active} aria-pressed={wip.active} aria-label="{wipText}. The working tree, on {wipAt.on}." title="{wipText}, on {wipAt.on}" style:left="{wipAt.x}px" style:top="{wipAt.y}px" style:--size="{WIP_R * 2}px" onclick={() => wip.open()}>
        {#if wip.changes}<span>{wip.changes > 99 ? '99+' : wip.changes}</span>{/if}
      </button>
    {/if}

    <!-- What the map is of, and under it what that mode leaves in. -->
    <div class="choices">
      <div class="choice" role="group" aria-label="What the map shows">
        {#each [['branches', 'Branches'], ['authors', 'Authors']] as [which, label] (which)}
          <button aria-pressed={mode === which} onclick={() => setMode(which as Mode)}>{label}</button>
        {/each}
      </div>
      {#if mode === 'authors'}
        <div class="row">
          <div class="choice" role="group" aria-label="Authors to show">
            {#each [['everyone', 'Everyone'], ['people', 'People'], ['bots', 'Bots']] as [which, label] (which)}
              <button aria-pressed={who === which} onclick={() => setWho(which as Who)}>{label}</button>
            {/each}
          </div>
          <div class="choice" role="group" aria-label="What an author opens into">
            {#each [['branch', 'By branch'], ['area', 'By area']] as [which, label] (which)}
              <button aria-pressed={by === which} onclick={() => setBy(which as OpenBy)}>{label}</button>
            {/each}
          </div>
        </div>
      {:else}
        <div class="choice" role="group" aria-label="Branches to show">
          {#each [['all', 'All'], ['local', 'Local'], ['remote', 'Remote']] as [which, label] (which)}
            <button aria-pressed={showing === which} onclick={() => show(which as Showing)}>{label}</button>
          {/each}
        </div>
      {/if}
    </div>

    <div class="zoom">
      <Stepper
        label="Zoom"
        value={scale.name}
        valueName="Zoom: {scale.name}. Choose how much time the rings mark"
        less={{ label: 'Zoom out', key: '−', off: zoom < widest ? false : widest === SCALES.length - 1 ? 'Zoomed out as far as it goes' : 'Nothing here is older than the last ring', run: () => zoomTo(zoomBy(zoom, 1, widest)) }}
        more={{ label: 'Zoom in', key: '+', off: zoom === 0 ? 'Zoomed in as far as it goes: a ring a day' : false, run: () => zoomTo(zoomBy(zoom, -1, widest)) }}
        items={() => SCALES.slice(0, widest + 1).map((s, level) => ({ label: s.name, checked: level === zoom, run: () => zoomTo(level) }))}
        tips="above"
      />
      <span class="visually-hidden" aria-live="polite">{scale.name}</span>
    </div>

    {#if mode === 'authors'}
      {const left = $derived(authorData && who !== 'bots' ? authorData.people - shown.filter((a) => !a.bot).length : 0)}
      <div class="legend">
        <div><i class="k-person"></i>A person</div>
        <div><i class="k-bot"></i>A bot</div>
        <!-- Kept short: the key is as wide as the layout keeps clear for it. -->
        <div class="more">Bigger: more commits</div>
        <div class="more">Closer: committed lately</div>
        {#if left > 0}<div class="more">{plural(left, 'person', 'people')} with fewer not shown</div>{/if}
      </div>
    {:else}
      <div class="legend">
        <div><i class="k-branch"></i>Local branch</div>
        <div><i class="k-remote"></i>Only on the remote</div>
        <div><i class="k-group"></i>Several, under one path</div>
        <div><i class="k-merged"></i>Nothing of its own left</div>
        <div><i class="k-tag"></i>Tag</div>
        {#if data.moreBranches}<div class="more">{plural(data.moreBranches, 'older branch', 'older branches')} not shown</div>{/if}
      </div>
    {/if}
    {/if}
  {/if}
</div>

<style>
  .map {
    position: absolute;
    inset: 0;
    z-index: 3;
    overflow: hidden;
    background: var(--paper);
  }

  .note {
    margin: 0;
    padding: 28px 24px;
    color: var(--ink-mute);
    font-style: italic;
  }

  .under {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .ring {
    fill: none;
    stroke: var(--paper-edge);
    stroke-dasharray: 4 5;
  }

  line {
    stroke-width: 1.75;
    stroke-opacity: 0.5;
  }

  /* A branch that's only on the remote is somebody else's: its line stands back, so local work
     reads first. */
  line.farline {
    stroke-width: 1.25;
    stroke-opacity: 0.24;
  }

  /* A stack's links are heavier: they're what the stack is. */
  line.stackline {
    stroke-width: 2.5;
    stroke-opacity: 0.7;
  }

  line.tagline {
    stroke-width: 1.25;
    stroke-dasharray: 4 4;
  }

  /* Set on the ring's line with paper behind it, as a contour's height is on a map. */
  .ringname {
    position: absolute;
    padding: 1px 6px;
    border-radius: var(--r-sm);
    background: var(--paper);
    font-family: var(--font-hand);
    font-size: calc(18px * var(--motif-hand-scale) * var(--ui-scale));
    line-height: 1;
    color: var(--ink-faint);
    transform: translate(-50%, -50%) rotate(calc(-2deg * var(--motif-hand-turn)));
    pointer-events: none;
    white-space: nowrap;
  }

  .tally {
    position: absolute;
    z-index: 2;
    padding: 2px 8px;
    border: none;
    border-radius: var(--r-sm);
    background: var(--paper-deep);
    font-family: var(--font-hand);
    font-size: calc(18px * var(--motif-hand-scale) * var(--ui-scale));
    line-height: 1.1;
    color: var(--ink-soft);
    transform: translate(-50%, -50%) rotate(calc(-2deg * var(--motif-hand-turn)));
    white-space: nowrap;
    cursor: pointer;
  }

  /* A node put somewhere by hand: a small pin's head at its edge. */
  .node.pinned::after {
    content: '';
    position: absolute;
    left: calc(50% - var(--reach) * 0.7 - 3px);
    top: calc(50% - var(--reach) * 0.7 - 3px);
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--ink);
    box-shadow: 0 0 0 2px var(--paper);
  }

  .node:not(.is-trunk) {
    touch-action: none;
  }

  /* The button is the press target: as big as the shape, and never smaller than 28px. The
     shape and the name are placed from its centre. */
  .node {
    position: absolute;
    width: max(28px, calc(var(--reach) * 2));
    height: max(28px, calc(var(--reach) * 2));
    padding: 0;
    border: none;
    border-radius: 50%;
    background: none;
    color: var(--ink);
    transform: translate(-50%, -50%);
    cursor: pointer;
    outline: none;
  }

  .node:hover,
  .node:focus-visible,
  .node.picked {
    z-index: 2;
  }

  /* The button is only the press target: nothing of its own shows behind a shape that
     doesn't fill it, such as a folder. */
  .node:hover,
  .node:active {
    background: none;
  }

  .shape {
    position: absolute;
    left: 50%;
    top: 50%;
    width: var(--size);
    height: var(--size);
    box-sizing: border-box;
    transform: translate(-50%, -50%);
    transition: filter var(--dur-quick);
  }

  .node.is-branch .shape {
    border-radius: 47% 53% 51% 49% / 53% 47% 52% 48%;
    background: color-mix(in srgb, var(--c) 80%, var(--paper));
  }

  .node.is-remote .shape {
    border-radius: 52% 48% 47% 53% / 48% 53% 47% 52%;
    background: color-mix(in srgb, var(--c) 20%, var(--paper));
    border: 1.75px dashed var(--c);
  }

  /* A group: several remote-only branches under one path. A doubled outline, and how many. */
  .node.is-group .shape {
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    background: color-mix(in srgb, var(--c) 14%, var(--paper));
    border: 1.5px dashed var(--c);
    box-shadow: 0 0 0 3px var(--paper), 0 0 0 4.25px color-mix(in srgb, var(--c) 55%, transparent);
  }

  .node.is-group .shape b {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    font-weight: 500;
    color: var(--ink-soft);
  }

  .node.is-merged .shape {
    border-radius: 50%;
    background: var(--paper);
    box-shadow: inset 0 0 0 2px var(--c);
  }

  /* A person: a filled circle in their colour, with their initials when there's room, as the
     timeline draws the start of a run. */
  .node.is-author .shape,
  .node.is-bot .shape {
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 49% 51% 52% 48% / 51% 48% 52% 49%;
    background: color-mix(in srgb, var(--c) 80%, var(--paper));
    color: var(--on-accent);
  }

  .node.is-author .shape b {
    font-family: var(--font-mono);
    font-size: calc(clamp(12px, calc(var(--size) * 0.34), 16px) * var(--ui-scale));
    font-weight: 500;
    line-height: 1;
  }

  /* What an author holds: a branch in their colour, lighter than they are, so the cluster
     reads as theirs and they stay its middle. */
  .node.is-branch.owned .shape {
    background: color-mix(in srgb, var(--c) 46%, var(--paper));
  }

  /* What has landed is in the trunk now: a ring, as a merged branch is among the branches.
     It's most of what anyone has written, and filled in it would outweigh its author. */
  .node.is-branch.owned.landed .shape {
    border-radius: 50%;
    background: color-mix(in srgb, var(--c) 8%, var(--paper));
    box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--c) 70%, var(--paper));
  }

  /* A folder an author worked in: a folder's outline in their colour. The outline is cut out
     of a layer of its own, so the focus ring round the shape isn't cut away with it. */
  .node.is-folder .shape::before,
  .node.is-files .shape::before {
    content: '';
    position: absolute;
    inset: 0;
    background: color-mix(in srgb, var(--c) 52%, var(--paper));
    clip-path: polygon(0% 12%, 36% 12%, 46% 26%, 100% 26%, 100% 90%, 0% 90%);
  }

  /* The files directly in a folder: a sheet with its corner turned. */
  .node.is-files .shape::before {
    background: color-mix(in srgb, var(--c) 30%, var(--paper));
    clip-path: polygon(16% 4%, 62% 4%, 84% 26%, 84% 96%, 16% 96%);
  }

  /* An opened folder is lighter: what's in it is drawn beside it. */
  .node.is-folder[aria-expanded='true'] .shape::before {
    background: color-mix(in srgb, var(--c) 24%, var(--paper));
  }

  /* The same branch under another open author, while one of them is pointed at. */
  .node.echo .shape {
    outline: 2px solid var(--c);
    outline-offset: 3px;
  }

  .node.quiet.echo .name {
    display: flex;
    background: var(--paper);
    box-shadow: 0 0 0 1px var(--paper-edge);
  }

  /* A bot isn't a person: paper inside a dashed line, and the Bot kind's icon. */
  .node.is-bot .shape {
    background: color-mix(in srgb, var(--c) 16%, var(--paper));
    border: 1.5px dashed var(--c);
    color: var(--ink-soft);
  }

  .node.is-tag .shape {
    border-radius: 5px;
    background: color-mix(in srgb, var(--c) 72%, var(--paper));
    transform: translate(-50%, -50%) rotate(45deg);
  }

  .node.is-trunk .shape {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    border-radius: 46% 54% 52% 48% / 53% 47% 53% 47%;
    background: var(--c);
    color: var(--on-accent);
    white-space: nowrap;
  }

  .node.is-trunk .shape b {
    max-width: 90%;
    overflow: hidden;
    text-overflow: ellipsis;
    font-family: var(--font-mono);
    font-size: calc(14px * var(--ui-scale));
    font-weight: 500;
  }

  .node.is-trunk .shape span {
    font-family: var(--font-ui);
    font-size: calc(13px * var(--ui-scale));
  }

  .node i {
    font-family: var(--font-hand);
    font-style: normal;
    font-size: calc(18px * var(--motif-hand-scale) * var(--ui-scale));
    line-height: 1;
    transform: rotate(calc(-3deg * var(--motif-hand-turn)));
  }

  .name i {
    color: var(--link);
  }

  .node:hover .shape {
    filter: brightness(1.08);
  }

  .node:focus-visible .shape,
  .node.picked .shape {
    outline: 2px solid var(--link);
    outline-offset: 4px;
  }

  .name {
    position: absolute;
    left: 50%;
    top: calc(50% + var(--reach) + 4px);
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 1px 5px;
    border-radius: var(--r-sm);
    /* Paper behind the words, so a line or a ring passing under them doesn't cross them out. */
    background: color-mix(in srgb, var(--paper) 84%, transparent);
    transform: translateX(-50%);
    white-space: nowrap;
    pointer-events: none;
  }

  .name.above {
    top: auto;
    bottom: calc(50% + var(--reach) + 4px);
    flex-direction: column-reverse;
  }

  .name b {
    max-width: 190px;
    overflow: hidden;
    text-overflow: ellipsis;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    font-weight: 400;
    line-height: 1.35;
  }

  .name small {
    font-family: var(--font-ui);
    font-size: calc(12.5px * var(--ui-scale));
    line-height: 1.3;
    color: var(--ink-mute);
  }

  /* A name that would run over another waits for the pointer or the focus. */
  .node.quiet .name {
    display: none;
  }

  .node.quiet:hover .name,
  .node.quiet:focus-visible .name,
  .node.quiet.picked .name {
    display: flex;
    background: var(--paper);
    box-shadow: 0 0 0 1px var(--paper-edge);
  }

  .card {
    position: absolute;
    z-index: 4;
    display: flex;
    flex-direction: column;
    gap: 4px;
    box-sizing: border-box;
    padding: 10px 12px;
    border: 1px solid var(--paper-edge);
    border-radius: var(--r-md);
    background: var(--paper);
    box-shadow: var(--shadow);
    font-size: calc(13px * var(--ui-scale));
    line-height: 1.4;
    color: var(--ink-soft);
    animation: drop-in var(--dur-base) var(--ease-ink);
  }

  .card > b {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-mono);
    font-size: calc(12.5px * var(--ui-scale));
    font-weight: 500;
    color: var(--ink);
  }

  .acts {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
  }

  /* The names and emails folded into one person, each with its commits. */
  .also {
    display: flex;
    flex-direction: column;
    gap: 1px;
    max-height: 96px;
    overflow-y: auto;
    color: var(--ink-mute);
  }

  /* The name and the count always show; a long email is what gives way. */
  .also .who {
    display: flex;
    gap: 6px;
    white-space: nowrap;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
  }

  .also .who b {
    flex: none;
    max-width: 55%;
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 500;
    color: var(--ink-soft);
  }

  .also .who span {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .also .who small {
    flex: none;
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-soft);
  }

  /* An author's latest commits in a folder: each a line that goes to the timeline. */
  .latest {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    color: var(--ink-mute);
  }

  /* A block, so a long subject is cut at its end and not from both sides. */
  .latest .btn {
    display: block;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: left;
  }

  /* A word under the trunk: what the map is waiting for, or why nobody is on it. */
  .word {
    position: absolute;
    z-index: 2;
    max-width: 260px;
    margin: 0;
    padding: 1px 8px;
    border-radius: var(--r-sm);
    background: color-mix(in srgb, var(--paper) 88%, transparent);
    font-family: var(--font-hand);
    font-size: calc(19px * var(--motif-hand-scale) * var(--ui-scale));
    line-height: 1.15;
    text-align: center;
    color: var(--ink-soft);
    transform: translateX(-50%) rotate(calc(-1.5deg * var(--motif-hand-turn)));
    pointer-events: none;
  }

  .badge {
    position: absolute;
    left: calc(50% + var(--reach) * 0.7 - 2px);
    top: calc(50% - var(--reach) * 0.7 - 14px);
    display: inline-flex;
    padding: 2px;
    border-radius: 50%;
    background: var(--paper);
    box-shadow: 0 0 0 1px var(--paper-edge);
    color: var(--ink-soft);
    pointer-events: none;
  }

  /* The working tree: a dashed ring, as in the timeline, with how many files have changed. */
  .wip {
    position: absolute;
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: center;
    width: var(--size);
    height: var(--size);
    box-sizing: border-box;
    padding: 0;
    border: 1.5px dashed var(--link);
    border-radius: 50%;
    background: var(--paper);
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--link-hover);
    transform: translate(-50%, -50%);
    cursor: pointer;
  }

  /* A bigger press target than the mark. */
  .wip::before {
    content: '';
    position: absolute;
    inset: -5px;
    border-radius: 50%;
  }

  .wip.dirty {
    background: color-mix(in srgb, var(--link) 16%, var(--paper));
  }

  .wip:focus-visible,
  .wip.picked {
    outline: 2px solid var(--link);
    outline-offset: 3px;
  }

  /* The switches: what the map is of, and under it what that mode leaves in. */
  .choices {
    position: absolute;
    left: 12px;
    top: 10px;
    z-index: 3;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
  }

  /* Two switches side by side. */
  .choices .row {
    display: flex;
    gap: 8px;
  }

  .choice {
    display: flex;
    gap: 2px;
    padding: 2px;
    border-radius: var(--r-md);
    background: color-mix(in srgb, var(--paper-deep) 90%, transparent);
  }

  .choice button {
    height: 24px;
    padding: 0 10px;
    border: none;
    border-radius: var(--btn-r-sm);
    background: none;
    font-family: var(--font-ui);
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink-mute);
    cursor: pointer;
  }

  .choice button[aria-pressed='true'] {
    background: var(--paper);
    color: var(--ink);
    box-shadow: 0 0 0 1px var(--paper-edge);
  }

  .zoom {
    position: absolute;
    right: 12px;
    bottom: 10px;
    z-index: 3;
    /* As wide as its longest name, so the steps stay put under the pointer. */
    --stepper-value: calc(114px * var(--ui-scale));
  }

  .legend {
    position: absolute;
    left: 16px;
    bottom: 14px;
    display: flex;
    flex-direction: column;
    gap: 7px;
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink-mute);
    pointer-events: none;
  }

  .legend div {
    display: flex;
    align-items: center;
    gap: 9px;
  }

  .legend i {
    display: inline-block;
    flex: none;
    width: 14px;
    height: 14px;
  }

  .legend .k-branch {
    border-radius: 47% 53% 51% 49% / 53% 47% 52% 48%;
    background: var(--lane-2);
  }

  .legend .k-remote {
    box-sizing: border-box;
    border-radius: 50%;
    border: 1.5px dashed var(--lane-5);
    background: color-mix(in srgb, var(--lane-5) 20%, var(--paper));
  }

  .legend .k-group {
    box-sizing: border-box;
    border-radius: 50%;
    border: 1.5px dashed var(--lane-3);
    box-shadow: 0 0 0 2px var(--paper), 0 0 0 3px color-mix(in srgb, var(--lane-3) 55%, transparent);
  }

  .legend .k-person {
    border-radius: 50%;
    background: var(--lane-2);
  }

  .legend .k-bot {
    box-sizing: border-box;
    border-radius: 50%;
    border: 1.5px dashed var(--ink-faint);
    background: color-mix(in srgb, var(--ink-faint) 16%, var(--paper));
  }

  .legend .k-merged {
    border-radius: 50%;
    box-shadow: inset 0 0 0 2px var(--lane-1);
  }

  .legend .k-tag {
    width: 11px;
    height: 11px;
    margin: 0 1.5px;
    border-radius: 2px;
    background: var(--accent-c);
    transform: rotate(45deg);
  }

  .legend .more {
    font-style: italic;
  }

  /* Less motion: the system asks for it, or the theme is High Contrast (data-less-motion, #1163). */
  :global(:root[data-less-motion]) .card {
    animation: none;
  }

  :global(:root[data-less-motion]) .shape {
    transition: none;
  }
</style>
