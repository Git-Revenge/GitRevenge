<script lang="ts">
  import { onMount } from 'svelte'
  import { Environment, Version } from '../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
  import type * as app from '../bindings/github.com/git-revenge/gitrevenge/internal/app/models.js'
  import { openInBrowser } from './lib/native'
  import CommandPalette from './lib/CommandPalette.svelte'
  import DropOverlay from './lib/DropOverlay.svelte'
  import { cliCommands } from './lib/cli'
  import { commands, isMac, provideCommands, type Command } from './lib/commands.svelte'
  import ErrorBanner from './lib/ErrorBanner.svelte'
  import { gitConfig } from './lib/gitconfig/config.svelte'
  import { insights } from './lib/insights/insights.svelte'
  import { ignoreRules } from './lib/ignorerules/ignoreRules.svelte'
  import { peopleTab } from './lib/people/tab.svelte'
  import { trailerCare } from './lib/filters/careDialog.svelte'
  import Lazy from './lib/ui/Lazy.svelte'
  import OperationBanner from './lib/OperationBanner.svelte'
  import PromptDialog from './lib/PromptDialog.svelte'
  import TrustDialog from './lib/TrustDialog.svelte'
  import RepoView from './lib/RepoView.svelte'
  import { session } from './lib/session.svelte'
  import StartPage from './lib/StartPage.svelte'
  import TabBar from './lib/TabBar.svelte'
  import TrailerProgress from './lib/TrailerProgress.svelte'
  import RepoFormat from './lib/RepoFormat.svelte'
  import { theme } from './lib/theme.svelte'
  import { prefs } from './lib/prefs.svelte'
  import { update } from './lib/update.svelte'
  import Icon from './lib/ui/Icon.svelte'
  import InkButton from './lib/ui/InkButton.svelte'
  import InkFilters from './lib/ui/InkFilters.svelte'
  import Mark from './lib/ui/Mark.svelte'
  import Modal from './lib/ui/Modal.svelte'
  import { reveal } from './lib/ui/motion'
  import Toasts from './lib/ui/Toasts.svelte'
  import './lib/toasts.svelte'

  let version = $state('')
  let env = $state<app.Environment | null>(null)
  /** The repository whose tab is on screen, as a list of one path or none. See the markup. */
  let onScreen = $derived(session.activeTab ? [session.activeTab.path] : [])

  provideCommands(() => {
    const list: Command[] = [
      {
        id: 'app.palette',
        group: 'App',
        title: 'Command palette',
        shortcut: 'Mod+K',
        aliases: ['Mod+Shift+P'],
        hidden: true,
        global: true,
        run: () => (commands.paletteOpen = !commands.paletteOpen),
      },
      { id: 'app.shortcuts', group: 'App', title: 'Keyboard shortcuts', keywords: 'keys help cheat sheet', shortcut: 'Mod+/', whenTyping: true, run: () => (commands.shortcutsOpen = true) },
      { id: 'app.open', group: 'App', title: 'Open repository…', shortcut: 'Mod+O', whenTyping: true, run: () => session.choose() },
      { id: 'app.clone', group: 'App', title: 'Clone a repository…', run: () => (commands.cloneOpen = true) },
      { id: 'app.keybindings', group: 'App', title: 'Customize keyboard shortcuts…', keywords: 'keys keybindings rebind hotkeys', run: () => (commands.keybindingsOpen = true) },
      { id: 'app.settings', group: 'App', title: 'Settings…', keywords: 'preferences options configuration zoom git path', shortcut: 'Mod+,', whenTyping: true, run: () => (commands.settingsOpen = true) },
      {
        id: 'app.theme',
        group: 'View',
        title: theme.resolved === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme',
        keywords: 'appearance colour color mode',
        run: () => session.run(() => theme.toggle()),
      },
      { id: 'app.about', group: 'App', title: 'About Git Revenge', keywords: 'version sponsor credits licenses homepage website', run: () => (commands.aboutOpen = true) },
      { id: 'app.update', group: 'App', title: 'Check for updates', keywords: 'new version release download', run: () => session.run(() => update.checkNow()) },
      {
        id: 'app.update-checks',
        group: 'App',
        title: update.checksOn ? 'Turn off update checks at startup' : 'Turn on update checks at startup',
        keywords: 'new version release network privacy',
        run: () => session.run(() => update.toggleChecks()),
      },
      {
        id: 'app.density',
        group: 'View',
        title: theme.density === 'compact' ? 'Show the graph as a timeline' : 'Show the graph as compact rows',
        // From an experimental view this goes back to the rows, at the other density.
        keywords: 'density rows history',
        run: () => session.run(() => theme.toggleDensity()),
      },
    ]
    list.push(...cliCommands(isMac))
    list.push({ id: 'gitconfig.global', group: 'Git config', title: 'Edit global git config', keywords: 'gitconfig settings user name email alias', run: () => gitConfig.show() })
    list.push({
      id: 'insights.open',
      group: 'Insights',
      title: session.activeTab ? `Insights for ${session.activeTab.name}` : 'Insights',
      keywords: 'scrum sprint review shipped stale branches conflicts hotspots report',
      run: () => insights.show(session.activeTab ? { kind: 'repo', id: session.activeTab.path } : undefined),
    })
    if (session.activeTab) {
      const repo = session.activeTab.path
      list.push({ id: 'gitconfig.local', group: 'Git config', title: "Edit this repository's git config", keywords: 'gitconfig local settings alias', run: () => gitConfig.show(repo) })
    }
    if (session.active)
      list.push({ id: 'tabs.home', group: 'Tabs', title: 'Go to the start page', keywords: 'home groups recent', shortcut: 'Mod+Shift+H', run: () => session.select('') })
    session.tabs.forEach((t, i) => {
      if (t.path === session.active)
        list.push({ id: `tabs.close`, group: 'Tabs', title: `Close ${t.name}`, keywords: 'tab', shortcut: 'Mod+W', whenTyping: true, run: () => session.close(t.path) })
      else list.push({ id: `tabs.${t.path}`, group: 'Tabs', title: `Switch to ${t.name}`, keywords: `tab ${t.path} ${t.head}`, run: () => session.select(t.path) })
      // Mod+1 … Mod+9 jump straight to a tab, as in browsers.
      if (i < 9) list.push({ id: `tabs.n${i + 1}`, group: 'Tabs', title: `Tab ${i + 1}`, shortcut: `Mod+${i + 1}`, hidden: true, whenTyping: true, run: () => session.select(t.path) })
    })
    if (session.active === session.insightsTabId)
      list.push({ id: 'tabs.close', group: 'Tabs', title: 'Close Insights', keywords: 'tab', shortcut: 'Mod+W', whenTyping: true, run: () => insights.close() })
    if (session.active === session.configTabId)
      list.push({ id: 'tabs.close', group: 'Tabs', title: 'Close Git Config', keywords: 'tab', shortcut: 'Mod+W', whenTyping: true, run: () => gitConfig.requestClose() })
    if (session.active === session.ignoreTabId)
      list.push({ id: 'tabs.close', group: 'Tabs', title: 'Close Ignore rules', keywords: 'tab', shortcut: 'Mod+W', whenTyping: true, run: () => ignoreRules.requestClose() })
    if (session.active === session.peopleTabId)
      list.push({ id: 'tabs.close', group: 'Tabs', title: 'Close People', keywords: 'tab', shortcut: 'Mod+W', whenTyping: true, run: () => peopleTab.requestClose() })
    if (session.activeTab) {
      const repo = session.activeTab.path
      list.push({ id: 'ignore.open', group: 'Repository', title: 'Edit ignore rules', keywords: 'gitignore exclude ignored files', run: () => ignoreRules.show(repo) })
      list.push({ id: 'people.open', group: 'Repository', title: 'See people', keywords: 'mailmap authors names identities who', run: () => peopleTab.show(repo) })
      list.push({ id: 'trailers.care', group: 'Repository', title: 'Trailer care', keywords: 'smart filters trailers keys rules join spelling reviewed-by closes fixes', run: () => trailerCare.show(repo) })
    }
    if (session.tabs.length > 0 || gitConfig.open || insights.open || ignoreRules.open || peopleTab.open) {
      // Cycle through the start page and every tab.
      const order = [
        '',
        ...session.tabs.map((t) => t.path),
        ...(gitConfig.open ? [session.configTabId] : []),
        ...(insights.open ? [session.insightsTabId] : []),
        ...(ignoreRules.open ? [session.ignoreTabId] : []),
        ...(peopleTab.open ? [session.peopleTabId] : []),
      ]
      const step = (d: number) => () => session.select(order[(order.indexOf(session.active) + d + order.length) % order.length])
      list.push(
        { id: 'tabs.next', group: 'Tabs', title: 'Next tab', shortcut: 'Mod+Tab', hidden: true, whenTyping: true, run: step(1) },
        { id: 'tabs.prev', group: 'Tabs', title: 'Previous tab', shortcut: 'Mod+Shift+Tab', hidden: true, whenTyping: true, run: step(-1) },
      )
    }
    const open = new Set(session.tabs.map((t) => t.path))
    for (const r of session.recent) {
      if (r.exists && !open.has(r.path)) list.push({ id: `recent.${r.path}`, group: 'Recent', title: `Open ${r.name}`, keywords: r.path, run: () => session.open(r.path) })
    }
    return list
  })

  /** Every app-wide shortcut is a command's; the dispatcher finds and runs it. */
  function onKey(e: KeyboardEvent) {
    if (!env || env.problem) return
    commands.dispatch(e)
  }

  onMount(async () => {
    ;[version, env] = await Promise.all([Version(), Environment(), theme.load()])
    void prefs.load()
    void commands.loadBindings()
    if (!env.problem) {
      await session.restore()
      await gitConfig.restore(session.savedConfigTab)
      await insights.restore(session.savedInsightsTab)
      await ignoreRules.restore(session.savedIgnoreTab)
      peopleTab.restore(session.savedPeopleTab)
      void update.startup()
    }
  })
</script>

<svelte:window onkeydown={onKey} />

<PromptDialog />
<TrustDialog />
<InkFilters />
<Toasts />
<CommandPalette />
<DropOverlay />
<!-- Dialogs load when first opened, to keep the main chunk small: see scripts/bundle-budget.mjs. -->
{#if commands.shortcutsOpen}
  <Lazy load={() => import('./lib/ShortcutsDialog.svelte')} onClose={() => (commands.shortcutsOpen = false)} />
{/if}
{#if commands.settingsOpen}
  <Lazy load={() => import('./lib/SettingsDialog.svelte')} onClose={() => (commands.settingsOpen = false)} />
{/if}
<!-- After Settings, so the shortcuts and Trailer care open over it (#1099). -->
{#if commands.keybindingsOpen}
  <Lazy load={() => import('./lib/KeybindingsDialog.svelte')} onClose={() => (commands.keybindingsOpen = false)} />
{/if}

{#if commands.aboutOpen}
  <Lazy load={() => import('./lib/about/AboutDialog.svelte')} {version} onClose={() => (commands.aboutOpen = false)} />
{/if}
{#if trailerCare.repo}
  <Lazy load={() => import('./lib/filters/TrailerCare.svelte')} repo={trailerCare.repo} onClose={() => trailerCare.close()} />
{/if}

{#if gitConfig.confirmClose}
  <Modal title="Discard unsaved config changes?" onClose={() => (gitConfig.confirmClose = false)}>
    <p>Closing Git Config discards your unsaved changes to:</p>
    <ul class="paths">
      {#each gitConfig.dirtyPaths as p (p)}<li><code>{p}</code></li>{/each}
    </ul>
    <div class="form-actions">
      <InkButton variant="secondary" onclick={() => (gitConfig.confirmClose = false)}>Keep editing</InkButton>
      <InkButton variant="danger" onclick={() => gitConfig.close()}>Discard and close</InkButton>
    </div>
  </Modal>
{/if}

{#if ignoreRules.confirmClose}
  <Modal title="Discard unsaved ignore rules?" onClose={() => (ignoreRules.confirmClose = false)}>
    <p>Closing Ignore rules discards your unsaved changes to:</p>
    <ul class="paths">
      {#each ignoreRules.dirty as p (p)}<li><code>{p}</code></li>{/each}
    </ul>
    <div class="form-actions">
      <InkButton variant="secondary" onclick={() => (ignoreRules.confirmClose = false)}>Keep editing</InkButton>
      <InkButton variant="danger" onclick={() => ignoreRules.close()}>Discard and close</InkButton>
    </div>
  </Modal>
{/if}

{#if commands.cloneOpen}
  {#key commands.cloneSeq}
    <Lazy load={() => import('./lib/CloneDialog.svelte')} onClose={() => (commands.cloneOpen = false)} />
  {/key}
{/if}

<div class="shell">
  {#if env?.problem}
    <main class="center">
      <div class="problem">
        <Mark size={56} label="Git Revenge" />
        <span class="hand">one more thing</span>
        <h1>Git Revenge needs git</h1>
        <p>{env.problem}</p>
        <p class="muted">
          Install git {env.minVersion} or newer, then restart Git Revenge.
          {#if env.gitPath}Found: <code>{env.gitPath}</code>{/if}
        </p>
        <InkButton size="lg" arrow onclick={() => openInBrowser('https://git-scm.com/downloads')}>Download git</InkButton>
      </div>
    </main>
  {:else if env}
    <TabBar />
    {#if session.problem}
      {#key session.problem}
        <ErrorBanner problem={session.problem} />
      {/key}
    {/if}
    {#if update.available || update.upToDate}
      <div class="banner notice" role="status" in:reveal out:reveal={{ out: true }}>
        <Icon name="update" />
        {#if update.available}
          <span class="message">Git Revenge {update.available.latest} is available. You have {update.available.current}.</span>
          <button class="btn sm secondary" onclick={() => openInBrowser(update.available!.url)}><Icon name="external" />Download</button>
        {:else}
          <span class="message">{update.upToDate}</span>
        {/if}
        <button class="btn sm quiet" onclick={() => update.dismiss()}>Dismiss</button>
      </div>
    {/if}
    <!-- A keyed each over the one repository on screen, where an if and a key would read more
         plainly, for what it hands a view: the path it was made for, which it can still read
         once its tab is no longer the one on screen. A view that's being taken down may be
         waiting on the backend, and reads its path again when the answer comes. Handed
         session.activeTab.path itself, that read throws as soon as the tab on screen isn't a
         repository (#849). -->
    {#each onScreen as path (path)}
      <OperationBanner {path} />
    {/each}
    <main>
      {#each onScreen as path (path)}
        <RepoView {path} />
      {:else}
        {#if session.active === session.configTabId && gitConfig.open}
          <Lazy load={() => import('./lib/gitconfig/GitConfigView.svelte')} />
        {:else if session.active === session.insightsTabId && insights.open}
          <Lazy load={() => import('./lib/insights/InsightsView.svelte')} />
        {:else if session.active === session.ignoreTabId && ignoreRules.open}
          <Lazy load={() => import('./lib/ignorerules/IgnoreRulesView.svelte')} />
        {:else if session.active === session.peopleTabId && peopleTab.open}
          <Lazy load={() => import('./lib/people/PeopleView.svelte')} />
        {:else}
          <StartPage />
        {/if}
      {/each}
    </main>
    <footer class="status">
      <span class="meta">git {env.gitVersion}</span>
      <RepoFormat path={session.activeTab?.path ?? ''} />
      <span class="meta">{env.lfsVersion ? env.lfsVersion.replace(/^git-lfs\/(\S+).*/, 'lfs $1') : 'git-lfs not found'}</span>
      <TrailerProgress path={session.activeTab?.path ?? ''} />
      <span class="spacer"></span>
      <span class="about">
        <button class="heart" onclick={() => (commands.aboutOpen = true)} aria-label="Sponsor Git Revenge" title="Sponsor Git Revenge"><Icon name="heart" size={14} /></button>
        <button class="meta" onclick={() => (commands.aboutOpen = true)} title="About Git Revenge">Git Revenge {version}</button>
      </span>
    </footer>
  {/if}
</div>

<style>
  .shell {
    display: flex;
    flex-direction: column;
    height: 100%;
  }

  main {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }

  .center {
    display: grid;
    place-items: center;
    padding: 24px;
  }

  .problem {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    max-width: 520px;
  }

  .problem > :global(svg) {
    margin-bottom: 12px;
  }

  .problem h1 {
    margin: 6px 0 12px;
    font-size: calc(36px * var(--ui-scale));
    font-weight: 400;
    letter-spacing: -0.02em;
    line-height: 1.1;
    font-variation-settings:
      'SOFT' 50,
      'WONK' 1;
  }

  .problem p {
    font-size: calc(16px * var(--ui-scale));
    line-height: 1.6;
  }

  .banner {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 8px 6px 14px;
    border-bottom: 1px solid var(--paper-edge);
    color: var(--ink);
  }

  .notice {
    background: color-mix(in srgb, var(--accent-a) 12%, transparent);
  }

  .notice > :global(svg) {
    color: var(--accent-a);
  }

  .message {
    flex: 1;
    min-width: 0;
    white-space: pre-wrap;
  }

  .status {
    display: flex;
    align-items: center;
    gap: 16px;
    min-height: 24px;
    padding: 0 14px;
    background: var(--paper-warm);
    border-top: 1px solid var(--paper-edge);
  }

  .spacer {
    flex: 1;
  }

  /* The sponsor heart and the version: both open the About dialog. */
  .about {
    display: flex;
    align-items: center;
    gap: 2px;
    margin-right: -6px;
  }

  .about button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 20px;
    padding: 0 6px;
    background: none;
    border: none;
    border-radius: var(--r-sm);
    transition:
      background-color var(--dur-quick),
      color var(--dur-quick);
  }

  .about button:focus-visible {
    outline-offset: -2px;
  }

  .about .meta:hover,
  .about .meta:focus-visible {
    background: var(--wash-hover);
    color: var(--ink);
  }

  .about .heart {
    width: 22px;
    padding: 0;
    color: var(--link);
  }

  .about .heart:hover,
  .about .heart:focus-visible {
    background: var(--selected);
    color: var(--link-hover);
  }

  .about .heart:hover :global(path),
  .about .heart:focus-visible :global(path) {
    fill: currentColor;
  }

  .muted {
    color: var(--ink-mute);
  }

  .paths {
    padding-left: 18px;
  }

  code {
    font-family: var(--font-mono);
    font-size: 0.9em;
    color: var(--accent-b);
  }
</style>
