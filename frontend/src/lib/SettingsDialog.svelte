<script lang="ts" module>
  /** The sections, most used first (#1094): Look and Diffs often, Views and Git and updates about once. */
  export const SECTIONS = [
    { id: 'look', label: 'Look' },
    { id: 'diffs', label: 'Diffs' },
    { id: 'repo', label: 'This repository' },
    { id: 'links', label: 'Links' },
    { id: 'pushing', label: 'Pushing' },
    { id: 'keyboard', label: 'Keyboard' },
    { id: 'views', label: 'Views' },
    { id: 'git', label: 'Git and updates' },
  ] as const
  export type SectionId = (typeof SECTIONS)[number]['id']

  // The section shown last, so Settings opens where it was left, until the app restarts.
  let remembered: SectionId = 'look'
</script>

<script lang="ts">
  // The settings panel, in sections down the left. The app's own settings are saved to the local
  // settings file (ADR 0005), a repository's to its git config (ADR 0009).
  import { ChooseFile, ChooseFolder, GitDiffAlgorithm, Preferences, RepoPreferences, SetPreferences, SetRepoPreferences } from '../../wailsjs/go/app/App.js'
  import { commands } from './commands.svelte'
  import { app } from '../../wailsjs/go/models'
  import { errorText } from './errors'
  import { gitConfig } from './gitconfig/config.svelte'
  import { session } from './session.svelte'
  import { prefs } from './prefs.svelte'
  import { theme } from './theme.svelte'
  import { EXPERIMENTS } from './graph/views'
  import Icon from './ui/Icon.svelte'
  import InkButton from './ui/InkButton.svelte'
  import Modal from './ui/Modal.svelte'
  import { update } from './update.svelte'
  import Loading from './ui/Loading.svelte'
  import LinksSettings from './links/LinksSettings.svelte'
  import PushingSettings from './PushingSettings.svelte'
  import { trailerCare } from './filters/careDialog.svelte'

  let { onClose }: { onClose: () => void } = $props()

  let p = $state<app.Preferences | null>(null)

  /** The few-option choices, as segmented controls: the same shape as the diff's Unified / Split. */
  const THEMES = [
    { value: '', label: 'System', title: 'Follow the operating system' },
    { value: 'light', label: 'Light', title: 'Ink Paper' },
    { value: 'dark', label: 'Dark', title: 'Ink Parchment' },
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
  let saving = $state(false)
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
  let repo = $state<app.RepoPreferences | null>(null)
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

  let section = $state<SectionId>(remembered)
  function show(id: SectionId) {
    section = id
    remembered = id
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
        repo = res
        kindText = Object.fromEntries(res.kinds.map((k) => [k.kind, joinPatterns(k.patterns)]))
        hideText = joinPatterns(res.hide)
        botText = joinPatterns(res.botAuthors ?? [])
      })
      .catch((e) => (error = errorText(e)))
  })

  function repoToSave(r: app.RepoPreferences): app.RepoPreferences {
    return app.RepoPreferences.createFrom({
      ...r,
      kinds: r.kinds.map((k) => {
        const patterns = splitPatterns(kindText[k.kind] ?? '')
        return { ...k, patterns, custom: !sameList(patterns, k.defaults) }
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
        initialGit = res.gitPath
      })
      .catch((e) => (error = errorText(e)))
  })

  async function chooseGit() {
    const f = await ChooseFile('Choose the git executable')
    if (f && p) p.gitPath = f
  }

  async function chooseCloneDir() {
    const d = await ChooseFolder('Folder to clone repositories into')
    if (d && p) p.cloneDir = d
  }

  async function save() {
    if (!p) return
    error = ''
    saving = true
    try {
      await SetPreferences(p)
      if (repo) await SetRepoPreferences(repoPath, repoToSave(repo))
      // Apply what can change now; the git executable waits for a restart.
      theme.mode = p.theme as typeof theme.mode
      theme.density = p.graphDensity === 'compact' ? 'compact' : 'comfortable'
      theme.experimental = p.experimentalViews ?? []
      // A view switched off stops showing: the graph goes back to its rows.
      if (!theme.experimental.includes(theme.savedView)) theme.savedView = ''
      update.checksOn = p.updateChecks
      prefs.zoom = p.zoom
      prefs.cloneDir = p.cloneDir
      prefs.forgeColors = p.forgeColors
      prefs.diffRibbon = p.diffRibbon
      prefs.diffAlgorithm = p.diffAlgorithm
      prefs.diffMoves = p.diffMoves
      prefs.diffCode = p.diffCode
      prefs.diffHideFormatting = p.diffHideFormatting
      prefs.apply()
      if (p.gitPath !== initialGit) {
        restartNote = true
        initialGit = p.gitPath
      } else onClose()
    } catch (e) {
      error = errorText(e)
    } finally {
      saving = false
    }
  }
</script>

<Modal title="Settings" eyebrow="make it yours" width={1040} {onClose}>
  {#if !p}
    {#if error}<p class="muted">{error}</p>{:else}<Loading />{/if}
  {:else}
    <form
      onsubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <div class="settings">
        <nav aria-label="Settings sections">
          {#each SECTIONS as s (s.id)}
            <button type="button" aria-current={section === s.id ? 'page' : undefined} onclick={() => show(s.id)}>{s.label}</button>
          {/each}
        </nav>

        <div class="pane">
          <header class="pane-head">
            <h3>{SECTIONS.find((s) => s.id === section)?.label}</h3>
            <p class="kept">{keptLine}</p>
          </header>

          {#if section === 'look'}
            <div class="setting">
              <span class="what"><span class="name" id="theme-label">Theme</span></span>
              <div class="segmented" role="group" aria-labelledby="theme-label">
                {#each THEMES as t (t.value)}
                  <button type="button" aria-pressed={p.theme === t.value} tabindex={p.theme === t.value ? 0 : -1} title={t.title} onclick={() => p && (p.theme = t.value)} onkeydown={(e) => pick(e, THEMES, p?.theme ?? '', (v) => p && (p.theme = v))}
                    >{t.label}</button
                  >
                {/each}
              </div>
            </div>
            <label class="setting">
              <span class="what"><span class="name">Zoom</span><span class="hint">Scales the whole app.</span></span>
              <span class="control"><span class="mono">{p.zoom}%</span><input type="range" min="80" max="150" step="5" bind:value={p.zoom} aria-valuetext="{p.zoom} percent" aria-label="Zoom" /></span>
            </label>
            <div class="setting">
              <span class="what"
                ><span class="name" id="density-label">Commit graph</span><span class="hint">Timeline gives each day a line and authors beside their commits; Compact is one commit to a line.</span></span
              >
              <div class="segmented" role="group" aria-labelledby="density-label">
                {#each DENSITIES as d (d.value)}
                  <button type="button" aria-pressed={p.graphDensity === d.value} tabindex={p.graphDensity === d.value ? 0 : -1} title={d.title} onclick={() => p && (p.graphDensity = d.value)} onkeydown={(e) => pick(e, DENSITIES, p?.graphDensity ?? '', (v) => p && (p.graphDensity = v))}
                    >{d.label}</button
                  >
                {/each}
              </div>
            </div>
            {@render toggle('forge-colors', 'Forge marks in their brands’ colours', 'GitHub, GitLab and the like, on the Remotes panel.', () => !!p?.forgeColors, (v) => p && (p.forgeColors = v))}
          {:else if section === 'diffs'}
            {@render toggle(
              'diff-code',
              'Read code to compare it',
              p.diffCode ? 'Changes are found token by token, with formatting and renames told apart. Off compares whole lines, as git does.' : 'Off: every diff compares whole lines, as git does.',
              () => !!p?.diffCode,
              (v) => p && (p.diffCode = v),
            )}
            <div class="langs" aria-label="Languages read as code">
              {#each p.languages ?? [] as l (l)}<span class="lang">{l}</span>{/each}
              <p class="hint">Read as code, with nothing to download. Other files get the line diff.</p>
            </div>
            {@render toggle('diff-format', 'Hide formatting-only changes', 'Whitespace, line breaks and how a value is written. Diffs you stage from show them anyway.', () => !!p?.diffHideFormatting, (v) => p && (p.diffHideFormatting = v), !p.diffCode)}
            {@render toggle('diff-moves', 'Find moved code', 'A block that moved shows once, as a move, instead of a deletion and an addition.', () => !!p?.diffMoves, (v) => p && (p.diffMoves = v))}
            {@render toggle('diff-ribbon', 'Ribbon between the sides', 'In the split view, bands join old lines to new ones, and the sides aren’t padded to line up.', () => !!p?.diffRibbon, (v) => p && (p.diffRibbon = v))}
            <label class="setting">
              <span class="what"
                ><span class="name">Line diff</span><span class="hint"
                  >How lines are matched up, for files not read as code and for the Lines view. Follows <code>diff.algorithm</code> in git config{repoPath
                    ? `, which ${repoName} sets to ${gitAlgorithm || 'nothing, so Myers'}`
                    : ''}, unless you pick one here.</span
                ></span
              >
              <select bind:value={p.diffAlgorithm} aria-label="Line diff">
                <option value="">As git does ({gitAlgorithm || 'myers'})</option>
                {#each ALGORITHMS as a (a.value)}
                  <option value={a.value}>{a.label}</option>
                {/each}
              </select>
            </label>
          {:else if section === 'repo'}
            {#if !repoPath}
              <p class="none">No repository is open. Open one to set its hidden branches, branch kinds, bot authors and how its trailers are read.</p>
            {:else if !repo}
              <Loading />
            {:else}
              <label class="setting">
                <span class="what"><span class="name" id="hidden-name">Hidden branches</span><span class="hint" id="hidden-hint">Left out of the sidebar and the graph. Patterns, with commas or spaces between them.</span></span>
                <input class="text" bind:value={hideText} placeholder="For example wip/*, gh-pages" spellcheck="false" autocomplete="off" aria-labelledby="hidden-name" aria-describedby="hidden-hint" />
              </label>
              <div class="setting stack">
                <span class="what"
                  ><span class="name">Branch kinds</span><span class="hint"
                    >Kinds change how branches look and behave. Patterns match the branch name without the remote, so <code>release/*</code> also matches <code>origin/release/1.4</code>; <code>*</code>
                    matches any run of characters.</span
                  ></span
                >
                <div class="kinds">
                  {#each repo.kinds as k (k.kind)}
                    {@const custom = !sameList(splitPatterns(kindText[k.kind] ?? ''), k.defaults)}
                    <label class="form-field">
                      <span class="kind-label">
                        {KIND_LABELS[k.kind]?.label ?? k.kind}
                        <span class="kind-hint">{KIND_LABELS[k.kind]?.hint ?? ''}</span>
                        {#if custom}
                          <button type="button" class="btn sm text" onclick={() => (kindText[k.kind] = joinPatterns(k.defaults))}>Use defaults</button>
                        {/if}
                      </span>
                      <input bind:value={kindText[k.kind]} placeholder={k.defaults.length ? '' : 'None by default'} spellcheck="false" autocomplete="off" />
                    </label>
                  {/each}
                </div>
              </div>
              {@render toggle(
                'cleanup',
                'Clean up merged branches after each pull',
                'Deletes a local branch once its upstream is deleted, if it has nothing unpushed. Trunk, Release, Environment and Docs branches, the branch you’re on and worktree branches are always kept. Undo brings them back.',
                () => !!repo?.cleanupOnPull,
                (v) => repo && (repo.cleanupOnPull = v),
              )}
              {@render toggle(
                'sync-notes',
                'Sync notes on fetch, pull and push',
                'Brings the remote’s notes in on fetch and pull, and sends yours when you push. Notes that have diverged are left alone, with a note saying so.',
                () => !!repo?.syncNotes,
                (v) => repo && (repo.syncNotes = v),
              )}
              <label class="setting">
                <span class="what"
                  ><span class="name" id="bot-authors-name">Bot authors</span><span class="hint" id="bot-authors-hint"
                    >Authors that aren’t people: patterns for a name or email, with commas between them; <code>*</code> matches any run of characters. A name ending in
                    <code>{repo.builtInBotAuthor?.replace('*', '') || '[bot]'}</code> is always a bot. Insights lists what these authors shipped with the dependency updates.</span
                  ></span
                >
                <input class="text" bind:value={botText} placeholder="For example Release Bot, *@bots.example.com" spellcheck="false" autocomplete="off" aria-labelledby="bot-authors-name" aria-describedby="bot-authors-hint" />
              </label>
              <div class="setting">
                <span class="what"
                  ><span class="name">Trailer care</span><span class="hint"
                    >How smart filters read {repoName}’s trailers: a misspelled key read as the right one, two keys read as one, what a key’s values are, and where it shows. Nothing there changes a commit.</span
                  ></span
                >
                <button
                  type="button"
                  class="btn quiet"
                  onclick={() => {
                    onClose()
                    trailerCare.show(repoPath)
                  }}><Icon name="filter" size={14} />Trailer care…</button
                >
              </div>
            {/if}
          {:else if section === 'links'}
            <LinksSettings
              bare
              active={repoPath}
              onShowConfig={(repo) => {
                onClose()
                void gitConfig.show(repo)
              }}
            />
          {:else if section === 'pushing'}
            <PushingSettings bare repo={repoPath} />
          {:else if section === 'keyboard'}
            <div class="setting">
              <span class="what"><span class="name">Keyboard shortcuts</span><span class="hint">Every command in the palette, with its keys. Record new ones for any of them. Ctrl+/ lists them.</span></span>
              <button
                type="button"
                class="btn quiet"
                onclick={() => {
                  onClose()
                  commands.keybindingsOpen = true
                }}><Icon name="keyboard" size={14} />Customize…</button
              >
            </div>
          {:else if section === 'views'}
            {#each EXPERIMENTS as x (x.id)}
              {@render toggle(
                `view-${x.id}`,
                x.label,
                x.about,
                () => (p?.experimentalViews ?? []).includes(x.id),
                (on) => {
                  if (!p) return
                  const rest = (p.experimentalViews ?? []).filter((v) => v !== x.id)
                  p.experimentalViews = on ? [...rest, x.id] : rest
                },
              )}
            {/each}
            <p class="hint">Off until you ask. A view you switch on joins the graph’s view menu; the graph still opens in Timeline. These can change or go away between versions.</p>
          {:else if section === 'git'}
            <label class="setting stack">
              <span class="what"
                ><span class="name">Git executable</span><span class="hint">Empty finds it automatically. In use now: <code>{p.gitInUse || 'none found'}</code>. A change takes effect after restarting Git Revenge.</span></span
              >
              <span class="row">
                <input class="text" bind:value={p.gitPath} placeholder={p.gitInUse} aria-label="Git executable" />
                <button type="button" class="btn quiet" onclick={chooseGit}><Icon name="folder" size={14} />Choose…</button>
              </span>
            </label>
            <label class="setting stack">
              <span class="what"><span class="name">Clone into</span><span class="hint">Where new clones go. Empty is the folder of the last repository you opened.</span></span>
              <span class="row">
                <input class="text" bind:value={p.cloneDir} aria-label="Clone into" />
                <button type="button" class="btn quiet" onclick={chooseCloneDir}><Icon name="folder" size={14} />Choose…</button>
              </span>
            </label>
            {@render toggle('updates', 'Check GitHub for a newer version at startup', 'The only request the app makes on its own.', () => !!p?.updateChecks, (v) => p && (p.updateChecks = v))}
            <div class="setting">
              <span class="what"><span class="name">Git config</span><span class="hint">Your name, email, aliases and everything else git reads, in the Git Config tab.</span></span>
              <button
                type="button"
                class="btn quiet"
                onclick={() => {
                  onClose()
                  void gitConfig.show(session.activeTab?.path ?? '')
                }}><Icon name="gear" size={14} />Edit git config…</button
              >
            </div>
          {/if}
        </div>
      </div>

      {#if error}<p class="error" role="alert">{error}</p>{/if}
      {#if restartNote}<p class="note" role="status">Saved. Restart Git Revenge to use the new git.</p>{/if}
      <span class="buttons">
        <InkButton type="submit" disabled={saving}>Save</InkButton>
        <InkButton variant="secondary" onclick={onClose}>{restartNote ? 'Close' : 'Cancel'}</InkButton>
      </span>
    </form>
  {/if}
</Modal>

<!-- A setting that's on or off: its name and what it does, and the box at the right. -->
{#snippet toggle(id: string, name: string, hint: string, get: () => boolean, set: (on: boolean) => void, disabled = false)}
  <label class="setting" for={id}>
    <span class="what"><span class="name" id="{id}-name">{name}</span><span class="hint" id="{id}-hint">{hint}</span></span>
    <input type="checkbox" {id} checked={get()} {disabled} onchange={(e) => set(e.currentTarget.checked)} aria-labelledby="{id}-name" aria-describedby="{id}-hint" />
  </label>
{/snippet}

<style>
  form {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  /* The sections down the left, the one shown on the right; each scrolls by itself. */
  .settings {
    display: flex;
    flex-wrap: wrap;
    gap: 0;
    height: min(560px, calc(100vh - 230px));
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
    font-size: 15px;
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
    font-size: 20px;
    font-weight: 500;
  }

  /* Where the section's settings are kept, as the mono meta rows read. */
  .kept {
    margin: 2px 0 0;
    font-family: var(--font-mono);
    font-size: 12px;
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
    font-size: 14px;
    border-radius: var(--r-sm);
    transition: border-color var(--dur-base);
  }

  .setting input:not([type='checkbox'], [type='range']):focus,
  .setting select:focus {
    border-color: var(--link);
    outline: none;
    box-shadow: 0 0 0 3px var(--selection);
  }

  .what {
    flex: 1 1 260px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .name {
    font-size: 15px;
    color: var(--ink);
  }

  .control {
    display: inline-flex;
    align-items: center;
    gap: 10px;
  }

  .mono {
    font-family: var(--font-mono);
    font-size: 13px;
  }

  .text {
    flex: 0 1 300px;
    min-width: 0;
    font-family: var(--font-mono);
    font-size: 13px;
  }

  .row {
    display: flex;
    gap: 6px;
  }

  .row input {
    flex: 1;
    min-width: 0;
  }

  .hint {
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--ink-mute);
  }

  .hint code {
    font-family: var(--font-mono);
    font-size: 12px;
    overflow-wrap: anywhere;
  }

  .none {
    margin: 16px 0;
    font-size: 14px;
    color: var(--ink-mute);
  }

  .langs {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 0 0 12px;
    border-bottom: 1px dashed var(--paper-edge);
  }

  .langs .hint {
    flex-basis: 100%;
  }

  .lang {
    padding: 2px 8px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--accent-a) 10%, transparent);
    color: var(--accent-a);
    font-family: var(--font-mono);
    font-size: 12px;
  }

  .kinds {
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
    font-size: 12px;
  }

  .form-field input {
    font-family: var(--font-mono);
    font-size: 13px;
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

  .buttons {
    display: flex;
    gap: 8px;
  }

  .muted {
    color: var(--ink-mute);
    font-style: italic;
  }

  .error {
    color: var(--danger);
  }

  .note {
    color: var(--success);
  }
</style>
