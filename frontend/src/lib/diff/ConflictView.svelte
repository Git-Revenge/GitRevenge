<script lang="ts" module>
  import { SvelteMap, SvelteSet } from 'svelte/reactivity'

  /** The files seen in conflict during the operation in progress, by repository, so the list
   * can keep showing the ones already settled. Forgotten when the operation ends. */
  const seenIn = new SvelteMap<string, SvelteSet<string>>()
</script>

<script lang="ts">
  import { untrack } from 'svelte'
  import { syntaxHighlighting, type LanguageSupport } from '@codemirror/language'
  import { EditorState } from '@codemirror/state'
  import { EditorView, lineNumbers } from '@codemirror/view'
  import { followCodeSize } from '../codeSize'
  import { codeHighlighter } from '../codeHighlight'
  import { ConflictContext, ConflictFile, ConflictOrigin, ConflictStop, ConflictSuggestions, DeclineRerere, ForgetResolution, OpenMergeTool, RepoState, ResolveConflict, TakeConflictSide, TurnOnRerere } from '../../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
  import type * as app from '../../../bindings/github.com/git-revenge/gitrevenge/internal/app/models.js'
  import type * as git from '../../../bindings/github.com/git-revenge/gitrevenge/internal/git/models.js'
  import { openInBrowser } from '../native'
  import { loadSkip } from './skips'
  import { session } from '../session.svelte'
  import { toasts } from '../toasts.svelte'
  import Icon from '../ui/Icon.svelte'
  import Loading from '../ui/Loading.svelte'
  import { highlightLines, languageFor, type Token } from './highlight'
  import { lineMarks, markTokens, nextPlace, parsePlaces, placeLines, sideView, sourceOf, startingResult, suggested, textFor, undecided, withChoice, type Parsed, type PlaceState, type Side, type Status, type Suggestion } from './places'
  import { placeDecorations } from './placesDeco'
  import { currentField, placesField, setCurrent, setPlaces, setSuggestions, suggestionsField } from './placesField'

  /** The conflict tool (issue #597): the result is the main view, each conflicted place a block
   * in it with its own choices. Conflict markers are never shown and never saved. */
  let { path, file, onClose, onOpen }: { path: string; file: string; onClose: () => void; onOpen?: (file: string) => void } = $props()

  type Show = 'result' | 'two' | 'three'
  const SHOWS: { show: Show; label: string }[] = [
    { show: 'result', label: 'Result only' },
    { show: 'two', label: 'Ours and theirs' },
    { show: 'three', label: 'Three-way' },
  ]

  let cf = $state<git.ConflictFile | null>(null)
  let op = $state<app.RepoState | null>(null)
  let around = $state<app.ConflictContext | null>(null)
  let parsed = $state.raw<Parsed>({ text: [''], places: [] })
  let places = $state.raw<PlaceState[]>([])
  let current = $state(-1)
  let show = $state<Show>('two')
  let busy = $state(false)
  let inTool = $state(false)
  let lang = $state.raw<LanguageSupport | null>(null)
  /** The file read as code (#946): its language, its places merged by token, its merge driver. */
  let reading = $state.raw<app.ConflictReading | null>(null)
  let suggestions = $state.raw<(Suggestion | null)[]>([])
  /** How each file of this stop stands, and what a merge driver settled. */
  let stop = $state.raw<app.ConflictStop | null>(null)

  let host = $state<HTMLDivElement>()
  let view: EditorView | undefined

  /** Suggestions still to keep, and places with nothing in them: both count as undecided. */
  let toKeep = $derived(suggested(places))
  let open = $derived(undecided(places))
  let left = $derived(toKeep + open)
  let total = $derived(places.length)
  /** A side deleted the file, or it's binary: there are no lines to choose between. */
  let wholeOnly = $derived(!!cf && (cf.binary || !cf.ours.exists || !cf.theirs.exists))
  let hasBase = $derived(parsed.places.some((p) => p.base !== null))

  // In a rebase git swaps the meaning: "ours" is what's being rebased onto.
  let rebasing = $derived(op?.operation === 'rebase')
  let oursName = $derived((rebasing ? op?.theirs : op?.ours) || 'HEAD')
  let theirsName = $derived((rebasing ? op?.ours : op?.theirs) || (op?.commit ? op.commit.slice(0, 7) : 'incoming'))
  let oursIs = $derived(rebasing ? "what you're rebasing onto" : op?.operation === 'merge' ? "what you're merging into" : 'where you are')
  let theirsIs = $derived(rebasing ? 'your commit being replayed' : "what's coming in")

  async function refreshFiles() {
    // The tally reads every file of the stop, so it arrives on its own when it's ready.
    void ConflictStop(path)
      .then((t) => (stop = t ?? null))
      .catch(() => {})
    const [st, ctx] = await Promise.all([RepoState(path).catch(() => null), ConflictContext(path).catch(() => null)])
    op = st
    around = ctx
    if (!st?.operation) seenIn.delete(path)
    else {
      const seen = seenIn.get(path) ?? new SvelteSet<string>()
      for (const f of st.conflicts ?? []) seen.add(f)
      seenIn.set(path, seen)
    }
  }

  let conflicted = $derived(op?.conflicts ?? [])
  let settled = $derived([...(seenIn.get(path) ?? [])].filter((f) => !conflicted.includes(f)).sort())

  async function load() {
    const c = await session.run(() => ConflictFile(path, file))
    if (!c) return
    lang = await languageFor(file)
    const p = parsePlaces(sourceOf(c))
    parsed = p
    reading = null
    suggestions = []
    cf = c
    current = parsed.places.length ? 0 : -1
    void suggest(p)
  }

  /** Reads the file as code and pre-fills each place whose sides can be combined. The tool is
   * already open by then, so places already chosen or typed into are left as they are. */
  async function suggest(p: Parsed) {
    const want = file
    const r = await ConflictSuggestions(
      path,
      want,
      p.places.map((x) => ({ ours: x.ours, base: x.base ?? '', theirs: x.theirs, hasBase: x.base !== null })),
    ).catch(() => null)
    if (!r || parsed !== p || file !== want) return
    reading = r
    suggestions = r.suggestions?.length === p.places.length ? r.suggestions.map((s) => ({ ...s, origins: s.origins ?? [], ours: s.ours ?? [], theirs: s.theirs ?? [] })) : []
    fill()
  }

  function fill() {
    if (!view) return
    const was = view.state.field(placesField)
    let now = was
    const changes: { from: number; to: number; insert: string }[] = []
    was.forEach((q, i) => {
      const s = suggestions[i]
      if (!s?.ok || q.status !== 'undecided') return
      // Changes are given against the text as it was; the places as they end up.
      changes.push({ from: q.from, to: q.to, insert: s.text })
      now = withChoice(now, i, 'suggested', s.text)
    })
    view.dispatch({ changes, effects: [setSuggestions.of(suggestions), setPlaces.of(now)] })
  }

  $effect(() => {
    void file
    void load()
  })

  $effect(() => {
    void session.revision[path]
    void refreshFiles()
  })

  // The result editor, built once the file is loaded. Starting the file again rebuilds it.
  let round = $state(0)
  $effect(() => {
    void round
    if (!cf || wholeOnly || !host) return
    const parent = host
    // The editor reports its places as it's built, which mustn't count as this effect reading
    // them: it would run again for every change it caused.
    return untrack(() => build(parent))
  })

  function build(parent: HTMLDivElement) {
    const start = startingResult(parsed, suggestions)
    const v = new EditorView({
      parent,
      state: EditorState.create({
        doc: start.doc,
        extensions: [
          lineNumbers(),
          followCodeSize,
          syntaxHighlighting(codeHighlighter),
          ...(lang ? [lang] : []),
          placesField,
          currentField,
          suggestionsField,
          // Clicking a place puts the cursor there, ready to type.
          placeDecorations(parsed, { choose, go: (i) => go(i, true, true) }),
          EditorView.updateListener.of((u) => {
            const next = u.state.field(placesField)
            if (next !== places) places = next
            if (u.selectionSet && !u.transactions.some((t) => t.effects.some((e) => e.is(setCurrent)))) {
              // The place the cursor is in becomes the current one.
              const at = u.state.selection.main.head
              const i = next.findIndex((p) => at >= p.from && at <= p.to && p.from !== p.to)
              if (i >= 0 && i !== current) queueMicrotask(() => go(i, false))
            }
          }),
        ],
      }),
    })
    v.dispatch({ effects: [setPlaces.of(start.places), setCurrent.of(start.places.length ? 0 : -1), setSuggestions.of(suggestions)] })
    view = v
    return () => {
      v.destroy()
      view = undefined
    }
  }

  function choose(index: number, status: Status) {
    if (!view) return
    const now = view.state.field(placesField)
    const p = now[index]
    if (!p) return
    const text = textFor(parsed.places[index], status, suggestions[index])
    // Writing a place by hand starts with the cursor at the end of what's there to edit.
    const writing = status === 'edited' ? { selection: { anchor: p.from + text.replace(/\n$/, '').length } } : {}
    view.dispatch({ changes: { from: p.from, to: p.to, insert: text }, effects: [setPlaces.of(withChoice(now, index, status, text)), setCurrent.of(index)], ...writing })
    current = index
    if (status === 'edited') view.focus()
  }

  /** Keeps every suggestion still waiting, after a look at them. Their text is already there. */
  function keepAll() {
    if (!view) return
    const now = view.state.field(placesField)
    view.dispatch({ effects: setPlaces.of(now.map((p) => (p.status === 'suggested' ? { ...p, status: 'combined' as const } : p))) })
  }

  function go(index: number, scroll = true, focus = false) {
    if (!view) return
    const p = view.state.field(placesField)[index]
    if (!p) return
    current = index
    view.dispatch({ effects: [setCurrent.of(index), ...(scroll ? [EditorView.scrollIntoView(p.from, { y: 'center' })] : [])], ...(scroll ? { selection: { anchor: p.from } } : {}) })
    if (focus) view.focus()
  }

  const step = (by: 1 | -1) => {
    const i = nextPlace(places, current, by)
    if (i >= 0) go(i)
  }

  // The sides of the current place, above the result.
  const SIDE_NAME: Record<Side, string> = { ours: 'Ours', base: 'Original', theirs: 'Theirs' }
  let panes = $derived.by(() => {
    if (show === 'result' || current < 0 || !parsed.places[current]) return []
    const sides: Side[] = show === 'three' && hasBase ? ['ours', 'base', 'theirs'] : ['ours', 'theirs']
    const s = suggestions[current]
    return sides.map((side) => {
      const v = sideView(parsed, current, side)
      const own = side === 'base' || !s ? [] : lineMarks(side === 'ours' ? parsed.places[current].ours : parsed.places[current].theirs, side === 'ours' ? s.ours : s.theirs)
      const tokens = highlightLines(v.lines.join('\n'), lang).map((line: Token[], n: number) => markTokens(line, own[n - v.from] ?? []))
      return { side, ...v, tokens }
    })
  })

  // Who last changed each side of the current place. Asked once per place and side.
  let origins = $state<Record<string, git.PlaceOrigin | null>>({})
  $effect(() => {
    const c = cf
    const i = current
    if (!c || i < 0 || show === 'result') return
    untrack(() => ask(c, i))
  })

  function ask(c: git.ConflictFile, i: number) {
    for (const side of ['ours', 'base', 'theirs'] as Side[]) {
      const key = `${i}:${side}`
      if (key in origins) continue
      const lines = placeLines(side === 'ours' ? c.ours.text : side === 'theirs' ? c.theirs.text : c.base.text, parsed, i, side)
      origins[key] = null
      if (!lines) continue
      void ConflictOrigin(path, file, side, lines.start, lines.end, loadSkip(path, localStorage))
        .then((o) => {
          if (o?.commit) origins[key] = o
        })
        .catch(() => {})
    }
  }

  /** After a file is settled: on to the next conflicted one, or back if that was the last. */
  async function afterwards() {
    await refreshFiles()
    const next = conflicted.find((f) => f !== file)
    if (next && onOpen) onOpen(next)
    else onClose()
  }

  async function settle(run: () => Promise<void>) {
    busy = true
    const ok = await session.run(async () => {
      await run()
      return true
    })
    busy = false
    if (ok) await afterwards()
  }

  const markResolved = () => {
    if (left || busy || !view) return
    const result = view.state.doc.toString()
    // A file that isn't UTF-8 came a character per byte, and goes back the same way (#1221).
    void settle(() => ResolveConflict(path, file, result, cf?.encoding ?? ''))
  }
  const take = (side: 'ours' | 'theirs') => void settle(() => TakeConflictSide(path, file, side))

  function startAgain() {
    origins = {}
    round++
    current = parsed.places.length ? 0 : -1
  }

  /** Files rerere settled with a resolution recorded before (#938): still to mark resolved, or
   * staged with rerere.autoUpdate, when they'd read as merged cleanly. */
  let reused = $derived(around?.rerere?.resolved ?? [])
  /** Those rerere staged, which aren't among the files to settle. */
  let reusedStaged = $derived(reused.filter((f) => !conflicted.includes(f)))

  /** Throws away the resolution rerere reused for f and opens its conflict again. */
  async function forget(f: string) {
    const done = await session.run(async () => {
      await ForgetResolution(path, f)
      return true
    })
    if (!done) return
    await refreshFiles()
    if (f === file) await load()
    else onOpen?.(f)
  }

  // The offer to turn rerere on, for a conflict resolved here before: made once.
  let offerGone = $state(false)
  let recurring = $derived(offerGone || around?.rerere?.on ? [] : (around?.rerere?.recurring ?? []))
  async function rerereOn() {
    offerGone = true
    const done = await session.run(async () => {
      await TurnOnRerere(path)
      return true
    })
    if (done) toasts.show('rerere is on for this repository: git will reuse your resolutions when a conflict comes back.')
    await refreshFiles()
  }
  function noRerere() {
    offerGone = true
    void DeclineRerere(path).catch(() => {})
  }

  async function mergeTool() {
    inTool = true
    await session.run(() => OpenMergeTool(path, file))
    inTool = false
    await refreshFiles()
    // The tool resolved it: there's nothing left to do here.
    if (!conflicted.includes(file)) {
      const next = conflicted[0]
      if (next && onOpen) onOpen(next)
      else onClose()
    }
  }

  function keys(e: KeyboardEvent) {
    // A dialog or menu over the tool has the keys.
    if (e.defaultPrevented || document.querySelector('[aria-modal="true"], [role="menu"]')) return
    if (e.key === 'F7') {
      e.preventDefault()
      step(e.shiftKey ? -1 : 1)
      return
    }
    // 1 and 2 take a side for the current place: bare when not typing, with Alt anywhere.
    const typing = (e.target as HTMLElement).closest?.('.cm-content, input, textarea')
    if ((e.key === '1' || e.key === '2') && current >= 0 && !wholeOnly && (e.altKey || !typing) && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      choose(current, e.key === '1' ? 'ours' : 'theirs')
    }
    // 3 keeps the current place's suggestion, when it has one.
    if (e.key === '3' && current >= 0 && suggestions[current]?.ok && (e.altKey || !typing) && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      choose(current, 'combined')
    }
  }

  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  let blocked = $derived([toKeep ? `${count(toKeep, 'suggestion', 'suggestions')} to keep` : '', open ? `${count(open, 'place is', 'places are')} still undecided` : ''].filter(Boolean).join(', '))

  /** How the file was read, for the chip beside its name: as code, or by lines and why. */
  let engine = $derived.by(() => {
    if (!reading?.language) return null
    const lang = reading.language
    const why: Record<string, string> = {
      size: 'the file is over 1 MB',
      time: `reading it as ${lang} took too long`,
      memory: `reading it as ${lang} needed too much memory`,
      errors: `more than a quarter of it doesn’t parse as ${lang}`,
      tokens: 'it’s too long to compare token by token',
      nesting: `its brackets nest deeper than anything read as ${lang}`,
      busy: `earlier files that took too long were still being read, so this one wasn’t read as ${lang}`,
    }
    if (reading.fallback) return { code: false, label: 'Read by lines', title: `No suggestions: ${why[reading.fallback] ?? `it couldn’t be read as ${lang}`}.` }
    return { code: true, label: `Read as ${lang}`, title: `Both sides parsed as ${lang}, so each place was merged token by token` }
  })
  let anySuggested = $derived(suggestions.some((s) => s?.ok))
  /** What a file in the list says about itself, from the stop's tally. */
  const tallyOf = (f: string) => stop?.files?.find((t) => t.path === f)
  const fileNote = (f: string) => {
    const t = tallyOf(f)
    if (!t?.places) return ''
    if (!t.suggested) return count(t.places, 'place', 'places')
    return t.suggested === t.places ? `${count(t.places, 'place', 'places')}, all suggested` : `${t.suggested} suggested, ${t.places - t.suggested} undecided`
  }
  const MERGE_DRIVERS = 'https://gitrevenge.com/docs/guide/conflicts#merge-drivers'
  /** Files git merged on its own; those a merge driver settled are listed with the driver. */
  let clean = $derived((around?.clean ?? []).filter((f) => !stop?.settled?.some((d) => d.path === f)))
</script>

<!-- The keys are heard at the window: on WebKit a clicked button doesn't take focus, so a
     listener on the tool itself would miss a key pressed after a click. -->
<svelte:window onkeydown={keys} />

<div class="conflict">
  <header class="view-head">
    <button class="btn quiet" onclick={onClose} title="Back"><Icon name="back" />Back</button>
    <span class="view-badge danger">Conflict</span>
    <span class="view-file" title={file}>{file}</span>
    {#if engine && !wholeOnly}
      <span class={['tag', 'engine', engine.code ? 'code' : 'lines']} title={engine.title}><span class="dot" aria-hidden="true"></span>{engine.label}</span>
    {/if}
    {#if cf && !wholeOnly && total}
      <span class={['tag', left ? 'left' : 'green']} role="status">{left ? `${left} of ${count(total, 'place', 'places')} left${toKeep ? ` · ${toKeep} suggested` : ''}` : `${total === 1 ? 'The place is' : `All ${total} places are`} decided`}</span>
    {/if}
    <span class="spacer"></span>
    {#if cf && !wholeOnly && toKeep > 1}
      <!-- A single suggestion is kept in its place; this is for keeping several after a look. -->
      <button class="btn sm secondary" onclick={keepAll} title="Keep every suggestion still waiting, as it is in the result">Keep all {toKeep} suggestions</button>
    {/if}
    {#if cf && !wholeOnly}
      {#if total > 1}
        <button class="btn sm quiet" onclick={() => step(-1)} title="The previous place (Shift+F7)"><span class="flip"><Icon name="chevron" size={14} /></span>Previous</button>
        <button class="btn sm quiet" onclick={() => step(1)} title="The next place (F7)"><Icon name="chevron" size={14} />Next <kbd>F7</kbd></button>
      {/if}
      {#if total}
        <span class="segmented" role="group" aria-label="Which sides to show above the result">
          {#each SHOWS as s (s.show)}
            <button aria-pressed={show === s.show} disabled={s.show === 'three' && !hasBase} title={s.show === 'three' && !hasBase ? "The original isn't known for this file" : undefined} onclick={() => (show = s.show)}>{s.label}</button>
          {/each}
        </span>
      {/if}
      <button class={['btn primary', left && 'off']} aria-disabled={left > 0 || undefined} disabled={busy} title={blocked || 'Save the result and mark the file resolved'} onclick={markResolved}>Mark resolved</button>
    {/if}
  </header>
  {#if cf && !wholeOnly && cf.encoding}
    <p class="encoding" role="status"><Icon name="info" size={15} />Shown and saved as Windows-1252: the file isn’t UTF-8.</p>
  {/if}

  <div class="body">
    <div class="work">
      {#if !cf}
        <Loading />
      {:else if wholeOnly}
        <div class="whole">
          <p>
            {#if cf.binary}This file is binary, so it can't be merged line by line.{:else if !cf.ours.exists}Ours ({oursName}) deleted this file and theirs ({theirsName}) changed it.{:else}Theirs ({theirsName}) deleted this file and ours ({oursName})
              changed it.{/if}
            Choose a whole version.
          </p>
          <div class="pair">
            <button class="btn secondary" disabled={busy} onclick={() => take('ours')}>{cf.ours.exists ? 'Take ours' : 'Delete it, as ours did'}</button>
            <button class="btn secondary" disabled={busy} onclick={() => take('theirs')}>{cf.theirs.exists ? 'Take theirs' : 'Delete it, as theirs did'}</button>
          </div>
        </div>
      {:else}
        {#if panes.length}
          <div class="panes code-ground" style:--cols={panes.length} aria-label="The versions of this place, read-only">
            {#each panes as pane (pane.side)}
              {const origin = $derived(origins[`${current}:${pane.side}`])}
              <section class="pane {pane.side}">
                <h4>
                  <span class="name">{SIDE_NAME[pane.side]}</span>
                  <span class="whose" title={pane.side === 'ours' ? oursIs : pane.side === 'theirs' ? theirsIs : ''}>{pane.side === 'ours' ? oursName : pane.side === 'theirs' ? theirsName : 'where both started'}</span>
                  <span class="spacer"></span>
                  {#if pane.side !== 'base'}
                    <button class="chip" onclick={() => choose(current, pane.side as Status)} title="Take {pane.side} for this place">Take <kbd>{pane.side === 'ours' ? '1' : '2'}</kbd></button>
                  {/if}
                </h4>
                <pre>{#each pane.tokens as line, n (n)}<span class={['ln', n >= pane.from && n < pane.to && 'own']}><span class="n">{pane.first + n}</span><span class="t">{#each line as t, k (k)}<span class={[t.cls, t.mark && 'changed']}>{t.text}</span>{/each}</span>
</span>{/each}{#if pane.from === pane.to}<span class="ln none"><span class="n"></span><span class="t">nothing here on this side</span>
</span>{/if}</pre>
                <p class="origin">{#if origin}{origin.author}{origin.past ? ' (past a skipped commit)' : ''} · {origin.subject}{:else}&nbsp;{/if}</p>
              </section>
            {/each}
          </div>
        {/if}
        <section class="result">
          <h4 class="meta">
            <span>Result</span>
            {#if anySuggested}
              <span class="legend" aria-label="What the colours in the result mean">
                <span class="key ours"><i aria-hidden="true"></i>From ours</span>
                <span class="key theirs"><i aria-hidden="true"></i>From theirs</span>
                <span class="key edited"><i aria-hidden="true"></i>Written by you</span>
                <span class="key suggested"><i aria-hidden="true"></i>Suggested, not yet kept</span>
              </span>
            {:else if engine && !engine.code}
              <span class="plain" role="note">{engine.title}</span>
            {:else}
              <span class="plain">editable: type anywhere, as in any editor</span>
            {/if}
            <span class="spacer"></span>
            <span class="plain">saved without conflict markers</span>
          </h4>
          {#key round}
            <div class="editor code-ground" bind:this={host}></div>
          {/key}
        </section>
      {/if}
    </div>

    <aside class="files" aria-label="Files in this {op?.operation || 'operation'}">
      <div>
        <span class="hand">both sides changed these</span>
        <h3>{conflicted.length ? `${count(conflicted.length, 'file', 'files')} to settle` : 'Nothing left to settle'}</h3>
      </div>
      <ul class="list">
        {#each conflicted as f (f)}
          <li class={[f === file && 'on']}>
            <span class="ic warn"><Icon name="warning" size={16} /></span>
            {#if f === file || !onOpen}<span class="mono name" title={f}>{f}</span>{:else}<button class="btn sm text name" title="Open {f}" onclick={() => onOpen(f)}>{f}</button>{/if}
            {#if reused.includes(f)}<span class="note" title="git's rerere resolved it as this conflict was resolved before">resolved as before</span>{:else if f === file && !wholeOnly && total}<span class="note">{total - left} of {count(total, 'place', 'places')}</span>{:else if f !== file && fileNote(f)}<span class="note">{fileNote(f)}</span>{/if}
          </li>
        {/each}
        {#each reusedStaged as f (f)}
          <li title="git's rerere resolved it as this conflict was resolved before, and staged it">
            <span class="ic ok"><Icon name="check" size={16} /></span><span class="mono name" title={f}>{f}</span><span class="note">resolved as before</span>
            <button class="btn sm text" disabled={busy} onclick={() => void forget(f)} title="Forget the recorded resolution and resolve {f} again">Forget</button>
          </li>
        {/each}
        {#each settled as f (f)}
          <li><span class="ic ok"><Icon name="check" size={16} /></span><span class="mono name" title={f}>{f}</span><span class="note">resolved</span></li>
        {/each}
        {#each stop?.settled ?? [] as d (d.path)}
          <li title="git ran this file's merge driver, set in .gitattributes, and it left no conflict"><span class="ic ok"><Icon name="check" size={16} /></span><span class="mono name">{d.path}</span><span class="driver">merged by {d.driver}</span></li>
        {/each}
      </ul>

      {#if recurring.length}
        <div class="card offer" role="status">
          <span class="meta">Seen before</span>
          <p>
            You’ve resolved {recurring.length === 1 ? `${recurring[0]}’s conflict` : `the conflicts in ${count(recurring.length, 'file', 'files')}`} before. Turn on rerere and git reuses a resolution
            when the same conflict comes back.
          </p>
          <div class="pair">
            <button class="btn sm secondary" disabled={busy} onclick={() => void rerereOn()} title="Sets rerere.enabled in this repository's git config">Turn on rerere</button>
            <button class="btn sm text" onclick={noRerere}>No thanks</button>
          </div>
        </div>
      {/if}

      {#if cf && reused.includes(file)}
        <div class="card reused">
          <span class="meta">Resolved as before</span>
          <p>git’s rerere resolved this file as this conflict was resolved before. Check it, then mark it resolved.</p>
          <button class="btn sm text" disabled={busy} onclick={() => void forget(file)} title="Forget the recorded resolution, and resolve the conflict again">Forget that resolution</button>
        </div>
      {/if}

      {#if cf}
        <div class="card">
          <span class="meta">For the whole file</span>
          {#if !wholeOnly}
            <div class="pair">
              <button class="btn sm secondary" disabled={busy} onclick={() => take('ours')} title="Resolve with ours throughout ({oursName})">Take ours</button>
              <button class="btn sm secondary" disabled={busy} onclick={() => take('theirs')} title="Resolve with theirs throughout ({theirsName})">Take theirs</button>
            </div>
            <button class="btn sm text" disabled={busy || (total > 0 && left === total)} onclick={startAgain}>Start this file again</button>
          {/if}
          {#if around?.mergeTool}
            <button class="btn sm text" disabled={busy || inTool} onclick={mergeTool} title="Opens {file} in {around.mergeTool}, from your git config">{inTool ? `Waiting for ${around.mergeTool}…` : `Open in ${around.mergeTool}`}</button>
          {/if}
        </div>
      {/if}

      {#if cf && !wholeOnly && reading}
        <div class="drivers">
          <span class="meta">Merge driver</span>
          {#if reading.driver && reading.driverCommand}
            <strong>{reading.driver} ran first</strong>
            <p>.gitattributes sends this file to {reading.driver}. What's here is what it couldn't settle.</p>
            <span class="mono cmd" title="merge.{reading.driver}.driver in your git config">{reading.driverCommand}</span>
          {:else if reading.driver}
            <strong>{reading.driver} isn't set up</strong>
            <p>.gitattributes sends this file to {reading.driver}, but git config has no <span class="mono">merge.{reading.driver}.driver</span>, so git used its own line merge.</p>
          {:else}
            <p>git used its own line merge. A merge driver such as mergiraf can merge by syntax in the terminal too; the app works with whatever git runs. <button class="btn sm text link" onclick={() => openInBrowser(MERGE_DRIVERS)}>Using a merge driver</button></p>
          {/if}
        </div>
      {/if}

      {#if clean.length}
        <div class="clean">
          <span class="meta">Merged cleanly · {clean.length}</span>
          <ul>
            {#each clean.slice(0, 8) as f (f)}<li class="mono" title={f}>{f}</li>{/each}
            {#if clean.length > 8}<li class="note">and {clean.length - 8} more</li>{/if}
          </ul>
        </div>
      {/if}
    </aside>
  </div>
</div>

<style>
  .conflict {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    container: conflict / inline-size;
  }

  .spacer {
    flex: 1;
  }

  .view-head {
    flex-wrap: wrap;
  }

  kbd {
    padding: 0 5px;
    border-radius: var(--r-sm);
    background: var(--paper-deep);
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    line-height: 18px;
    color: var(--ink-soft);
  }

  .flip {
    display: inline-flex;
    transform: rotate(180deg);
  }

  .tag.left {
    background: var(--warning-wash);
    color: var(--warning);
  }

  /* How the file was read: as code, or by lines with the reason in its title. */
  .tag.engine {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: var(--paper-warm);
    color: var(--ink-soft);
  }

  .tag.engine .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--success);
  }

  .tag.engine.lines .dot {
    background: var(--ink-mute);
  }

  /* Off until every place is decided, but still there to say why. */
  .btn.off {
    opacity: 0.5;
    cursor: not-allowed;
  }

  /* As the diff view's note on how a file is shown. */
  .encoding {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    padding: 6px 14px;
    border-bottom: 1px solid var(--paper-edge);
    background: var(--warning-wash);
    color: var(--ink);
    font-size: calc(13px * var(--ui-scale));
  }

  .body {
    flex: 1;
    min-height: 0;
    display: flex;
  }

  .work {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .whole {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
    padding: 24px;
    color: var(--ink-soft);
  }

  .whole p {
    margin: 0;
    max-width: 60ch;
  }

  .pair {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  /* The sides of the current place: read-only, a few lines each. */
  .panes {
    flex: none;
    display: grid;
    grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
    max-height: 40%;
    border-bottom: 2px solid var(--code-edge, var(--paper-edge));
    overflow: auto;
    font-size: calc(13px * var(--code-scale));
  }

  .pane {
    min-width: 0;
    display: flex;
    flex-direction: column;
    border-right: 1px solid var(--code-edge, rgba(var(--lift-rgb), 0.12));
  }

  .pane:last-child {
    border-right: none;
  }

  .pane h4 {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 32px;
    margin: 0;
    padding: 2px 8px 2px 12px;
    font-family: var(--font-ui);
    font-size: calc(13px * var(--ui-scale));
    font-weight: 600;
    color: var(--code-text);
    background: rgba(var(--lift-rgb), 0.06);
  }

  .whose {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-mono);
    font-weight: 400;
    color: var(--code-comment);
  }

  .pane pre {
    flex: 1;
    margin: 0;
    padding: 4px 0;
    overflow-x: auto;
    font-family: var(--font-code);
    color: var(--code-text);
    tab-size: 4;
  }

  .ln {
    display: block;
    white-space: pre;
  }

  .ln .n {
    display: inline-block;
    width: 36px;
    padding-right: 10px;
    text-align: right;
    color: var(--code-comment);
    user-select: none;
  }

  .pane.ours .ln.own {
    background: color-mix(in srgb, var(--diff-ours) 10%, transparent);
  }

  .pane.theirs .ln.own {
    background: color-mix(in srgb, var(--diff-theirs) 10%, transparent);
  }

  .pane.base .ln.own {
    background: rgba(var(--lift-rgb), 0.08);
  }

  /* What each side changed against the original, P4Merge-style. */
  .pane.ours .changed {
    border-radius: 2px;
    background: color-mix(in srgb, var(--diff-ours) 14%, transparent);
    text-decoration: underline 2px var(--diff-ours);
    text-underline-offset: 3px;
    text-decoration-skip-ink: none;
  }

  .pane.theirs .changed {
    border-radius: 2px;
    background: color-mix(in srgb, var(--diff-theirs) 14%, transparent);
    text-decoration: underline 2px var(--diff-theirs);
    text-underline-offset: 3px;
    text-decoration-skip-ink: none;
  }

  .ln.none .t {
    font-family: var(--font-ui);
    font-style: italic;
    color: var(--code-comment);
  }

  .origin {
    margin: 0;
    padding: 2px 12px 6px;
    font-family: var(--font-ui);
    font-size: calc(12px * var(--ui-scale));
    color: var(--code-comment);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .chip,
  .editor :global(.chip) {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 24px;
    padding: 0 10px;
    border: 1px solid rgba(var(--lift-rgb), 0.22);
    border-radius: 999px;
    background: none;
    font-family: var(--font-ui);
    font-size: calc(13px * var(--ui-scale));
    color: var(--code-text);
    cursor: pointer;
  }

  .chip:hover,
  .editor :global(.chip:hover:not(:disabled)) {
    background: rgba(var(--lift-rgb), 0.1);
  }

  .editor :global(.chip.on) {
    border-color: transparent;
    background: var(--code-text);
    color: var(--code-bg);
  }

  .editor :global(.chip:disabled) {
    cursor: default;
  }

  .chip kbd {
    background: rgba(var(--lift-rgb), 0.16);
    color: var(--code-text);
  }

  .result {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .result h4 {
    display: flex;
    gap: 12px;
    margin: 0;
    padding: 8px 14px 6px;
    font-weight: normal;
  }

  .plain {
    text-transform: none;
    letter-spacing: 0;
    font-family: var(--font-ui);
    color: var(--ink-mute);
  }

  .editor {
    flex: 1;
    min-height: 0;
    overflow: auto;
    font-size: calc(13px * var(--code-scale));
    tab-size: 4;
  }

  .editor :global(.cm-editor) {
    height: 100%;
    background: var(--code-bg);
    color: var(--code-text);
  }

  .editor :global(.cm-gutters) {
    background: var(--code-bg);
    color: var(--code-comment);
    border-right: 1px solid rgba(var(--lift-rgb), 0.08);
  }

  .editor :global(.cm-content) {
    font-family: var(--font-code);
    caret-color: var(--code-text);
  }

  .editor :global(.cm-cursor) {
    border-left-color: var(--code-text);
  }

  .editor :global(.cm-focused) {
    outline: none;
  }

  /* A place in the result: its heading with the choices, then its own lines. */
  /* Its own text never widens the editor: a long reason wraps instead of pushing the
     choices out of view. */
  .editor :global(.place) {
    contain: inline-size;
    white-space: normal;
    margin-top: 2px;
    border-top: 1px solid rgba(var(--lift-rgb), 0.16);
    font-family: var(--font-ui);
    cursor: default;
  }

  .editor :global(.place-head) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    min-height: 34px;
    padding: 4px 10px 4px 14px;
    background: rgba(var(--lift-rgb), 0.07);
    color: var(--code-text);
  }

  .editor :global(.place.current .place-head) {
    background: rgba(var(--lift-rgb), 0.13);
    box-shadow: inset 3px 0 0 var(--diff-current);
  }

  .editor :global(.place-label) {
    font-size: calc(13px * var(--ui-scale));
    font-weight: 600;
  }

  .editor :global(.place.undecided .place-label) {
    color: var(--diff-edited);
  }

  .editor :global(.place-gap) {
    flex: 1;
  }

  .editor :global(.place-sides) {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    border-bottom: 1px solid rgba(var(--lift-rgb), 0.16);
  }

  .editor :global(.place-side) {
    min-width: 0;
    padding: 6px 14px 8px;
    opacity: 0.85;
  }

  .editor :global(.place-side.theirs) {
    border-left: 1px solid rgba(var(--lift-rgb), 0.12);
  }

  .editor :global(.place-side-name) {
    display: block;
    font-size: calc(12px * var(--ui-scale));
    color: var(--code-comment);
  }

  .editor :global(.place-side-text) {
    margin: 2px 0 0;
    overflow-x: auto;
    font-family: var(--font-code);
    font-size: calc(13px * var(--code-scale));
    color: var(--code-text);
  }

  .editor :global(.place-side-none) {
    font-size: calc(13px * var(--ui-scale));
    font-style: italic;
    color: var(--code-comment);
  }

  .editor :global(.place-line.ours) {
    background: color-mix(in srgb, var(--diff-ours) 10%, transparent);
  }

  .editor :global(.place-line.theirs) {
    background: color-mix(in srgb, var(--diff-theirs) 10%, transparent);
  }

  .editor :global(.place-line.both) {
    background: rgba(var(--lift-rgb), 0.07);
  }

  .editor :global(.place-line.edited) {
    background: color-mix(in srgb, var(--diff-edited) 10%, transparent);
  }

  /* A suggestion not yet kept: a dashed edge down its heading and lines. */
  .editor :global(.place.suggested .place-head),
  .editor :global(.place-line.suggested) {
    box-shadow: inset 2px 0 0 transparent;
    border-left: 2px dashed var(--diff-suggested);
  }

  .editor :global(.place.suggested.current .place-head) {
    box-shadow: inset 3px 0 0 var(--diff-current);
  }

  .editor :global(.place-line.combined) {
    background: rgba(var(--lift-rgb), 0.04);
  }

  .editor :global(.place-why) {
    min-width: 0;
    font-size: calc(13px * var(--ui-scale));
    font-style: italic;
    color: var(--code-comment);
  }

  /* The tokens a reason names, as they're written. */
  .editor :global(.place-why code) {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    font-style: normal;
    color: var(--code-text);
  }

  /* Where each part of a suggestion came from. */
  .editor :global(.origin.ours) {
    border-radius: 2px;
    background: color-mix(in srgb, var(--diff-ours) 14%, transparent);
    text-decoration: underline 2px var(--diff-ours);
    text-underline-offset: 3px;
    text-decoration-skip-ink: none;
  }

  .editor :global(.origin.theirs) {
    border-radius: 2px;
    background: color-mix(in srgb, var(--diff-theirs) 14%, transparent);
    text-decoration: underline 2px var(--diff-theirs);
    text-underline-offset: 3px;
    text-decoration-skip-ink: none;
  }

  .editor :global(.origin.both) {
    border-radius: 2px;
    background: rgba(var(--lift-rgb), 0.1);
  }

  .legend {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 4px 12px;
  }

  .key {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-weight: 400;
    text-transform: none;
    letter-spacing: 0;
  }

  .key i {
    width: 12px;
    height: 10px;
    border-radius: 2px;
  }

  .key.ours i {
    background: color-mix(in srgb, var(--diff-ours) 55%, transparent);
  }

  .key.theirs i {
    background: color-mix(in srgb, var(--diff-theirs) 60%, transparent);
  }

  .key.edited i {
    background: color-mix(in srgb, var(--diff-edited) 45%, transparent);
  }

  .key.suggested i {
    border-left: 2px dashed var(--diff-suggested);
    border-radius: 0;
  }

  /* The files of the operation, beside the tool. */
  .files {
    flex: none;
    width: 300px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 18px 18px;
    border-left: 1px solid var(--paper-edge);
    overflow-y: auto;
  }

  h3 {
    margin: 0;
    font-size: calc(18px * var(--ui-scale));
    font-weight: 500;
    letter-spacing: -0.01em;
  }

  .list,
  .clean ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .list li {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 36px;
    padding: 0 8px;
    border-radius: var(--r-sm);
  }

  .list li.on {
    background: var(--selected);
  }

  .mono {
    font-family: var(--font-mono);
    font-size: calc(13px * var(--ui-scale));
  }

  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: left;
    justify-content: flex-start;
  }

  .note {
    flex: none;
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink-mute);
  }

  .ic {
    display: inline-flex;
    flex: none;
  }

  .ic.warn {
    color: var(--warning);
  }

  .ic.ok {
    color: var(--success);
  }

  .card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 12px 14px;
    border-radius: var(--r-md);
    background: var(--paper-warm);
  }

  /* rerere's part (#938): a resolution reused, and the offer to turn it on. */
  .card p {
    margin: 0;
    font-size: calc(14px * var(--ui-scale));
    line-height: 1.5;
    color: var(--ink-soft);
  }

  .card.offer,
  .card.reused {
    border-left: 3px solid var(--accent-b);
  }

  .driver {
    flex: none;
    padding: 1px 7px;
    border-radius: 4px;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    background: var(--accent-b-wash, var(--paper-warm));
    color: var(--accent-b, var(--ink-soft));
  }

  .drivers {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 14px;
    border-top: 1px dashed var(--paper-edge);
  }

  .drivers p {
    margin: 0;
    font-size: calc(14px * var(--ui-scale));
    line-height: 1.5;
    color: var(--ink-soft);
  }

  .drivers .cmd {
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-mute);
    overflow-wrap: anywhere;
  }

  .link {
    display: inline;
    height: auto;
    padding: 0;
  }

  .clean li {
    min-height: 26px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ink-soft);
  }

  /* In a narrow column the files go under the tool. */
  @container conflict (max-width: 760px) {
    .body {
      flex-direction: column;
      overflow-y: auto;
    }

    .work {
      flex: none;
      min-height: 420px;
    }

    .files {
      width: auto;
      border-left: none;
      border-top: 1px solid var(--paper-edge);
      overflow: visible;
    }
  }
</style>
