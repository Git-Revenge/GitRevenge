<script lang="ts">
  // Asked before a repository opens for the first time, when its own git config or hooks
  // would run programs (app.TrustQuestion in Go). A clone never brings such settings with
  // it, so this is only seen for a repository that arrived with its .git folder already made,
  // or one the user set up that way themselves. Nothing in it has been run yet.
  import { session } from './session.svelte'
  import InkButton from './ui/InkButton.svelte'
  import Modal from './ui/Modal.svelte'

  let question = $derived(session.trustQuestion)
  let findings = $derived(question?.findings ?? [])
  let settings = $derived(findings.filter((f) => f.kind === 'config'))
  let hooks = $derived(findings.filter((f) => f.kind === 'hook'))
  // What the scan didn't get to: more nested repositories than it reads.
  let unread = $derived(findings.filter((f) => f.kind === 'nested'))
  let busy = $state(false)

  /** Where a finding is, in words: nothing for the repository's own config and hooks. git
   * runs commands in the repositories nested inside one, and in the folder a remote points at
   * when it pushes there, so theirs count too. */
  function place(f: { where?: string; remote?: string; remoteSetting?: boolean; remoteOf?: string }): string {
    const where = f.where
    // git runs a push's hooks in the folder a remote points at, or that a setting such as
    // branch.main.pushRemote names in place of a remote, a submodule's remotes among them.
    if (f.remote) {
      const what = f.remoteSetting ? f.remote : `the remote ${f.remote}`
      const of = f.remoteOf ? ` in ${f.remoteOf}` : ''
      return `In ${where}, the folder ${what}${of} points at`
    }
    if (!where) return ''
    if (where.endsWith('config.worktree')) return `In a working tree’s own settings, ${where}`
    if (where.startsWith('.git/modules/')) return `In a submodule’s git folder, ${where}`
    return `In ${where}, a repository nested in this one`
  }

  async function trust() {
    busy = true
    try {
      await session.trustAndOpen()
    } finally {
      busy = false
    }
  }
</script>

{#if question}
  {#key question.path}
    <Modal title="Let {question.name} run its own programs?" eyebrow="before it opens" width={600} layer={300} scrimCloses={false} onClose={() => session.declineTrust()}>
      <div class="body">
        <p class="form-note lead">
          This repository has git settings of its own that run programs on your computer, or that Git Revenge can’t say are harmless. Nothing has been run yet. A repository you cloned has none of these unless you added
          them; one that came as a folder or an archive has whatever its maker put there.
        </p>
        <p class="where" title={question.path}>{question.path}</p>

        {#if settings.length}
          <h3>Settings in its git config</h3>
          <ul aria-label="Settings that run programs">
            {#each settings as f (f.where + '\n' + f.name + '\n' + f.value)}
              <li>
                {#if place(f)}<span class="in">{place(f)}</span>{/if}
                <code class="what"><span class="name">{f.name}</span> = {f.value}</code>
                <span class="why">This {f.why}.</span>
              </li>
            {/each}
          </ul>
        {/if}

        {#if hooks.length}
          <h3>Hook scripts in its git folder</h3>
          <ul aria-label="Hook scripts">
            {#each hooks as f (f.where + '\n' + f.name)}
              <li>
                {#if place(f)}<span class="in">{place(f)}</span>{/if}
                <code class="what"><span class="name">{f.name}</span></code>
                <span class="why">This {f.why}.</span>
              </li>
            {/each}
          </ul>
        {/if}

        {#if unread.length}
          <h3>Nested repositories</h3>
          {#each unread as f (f.why)}
            <p class="why">This repository {f.why}, so there may be more than is listed here.</p>
          {/each}
        {/if}

        <p class="form-warning">Only go on if you know where this repository came from and what these do. Opening it lets git run them, now and from then on.</p>
        <div class="form-actions">
          <InkButton onclick={() => session.declineTrust()}>Don’t open</InkButton>
          <InkButton variant="danger" disabled={busy} onclick={trust}>Trust and open</InkButton>
        </div>
      </div>
    </Modal>
  {/key}
{/if}

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .lead {
    color: var(--ink-soft);
  }

  .where {
    margin: 0;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-mute);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  h3 {
    margin: 4px 0 0;
    font-size: calc(13px * var(--ui-scale));
    font-weight: 600;
    color: var(--ink);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-height: 240px;
    overflow-y: auto;
  }

  li {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .what {
    padding: 6px 10px;
    background: var(--code-bg);
    color: var(--code-text);
    border-radius: var(--r-sm);
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .name {
    font-weight: 600;
  }

  .why {
    margin: 0;
    font-size: calc(13px * var(--ui-scale));
    color: var(--ink-mute);
  }

  .in {
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-soft);
    overflow-wrap: anywhere;
  }
</style>
