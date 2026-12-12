<script lang="ts">
  // What moved between a submodule's two commits (#1240), read inside it: the commits one has
  // that the other hasn't, each way, and what isn't committed in it. A submodule with no
  // repository here has nothing to read: Update brings it. So does one left behind the commit
  // recorded for it, as a pull leaves it, where staging would take that pull's commits back.
  import { SubmoduleLog, UpdateSubmodule } from '../../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
  import type * as git from '../../../bindings/github.com/git-revenge/gitrevenge/internal/git/models.js'
  import { errorText } from '../errors'
  import { session } from '../session.svelte'
  import { insideSaid, sidesOf } from '../submodule'
  import Icon from '../ui/Icon.svelte'
  import { ago } from '../versions'

  let {
    path,
    file,
    contents,
    mode,
    notHere = $bindable(false),
  }: {
    path: string
    file: string
    contents: git.FileContents
    mode: string
    /** Set when it isn't checked out here: there's no repository to open as a tab. */
    notHere?: boolean
  } = $props()

  let log = $state<(git.SubmoduleLog & { new: git.SubmoduleCommit[]; back: git.SubmoduleCommit[] }) | null>(null)
  $effect(() => {
    notHere = log?.move.unknown === 'not-checked-out'
  })
  let error = $state('')
  let updating = $state(false)
  let reads = $state(0)

  const from = $derived(contents.old.submodule ? (contents.old.commit ?? '') : '')
  const to = $derived(contents.new.submodule ? (contents.new.commit ?? '') : '')
  const inside = $derived(mode === 'unstaged')
  const name = $derived(file.split('/').pop() ?? file)
  const sides = $derived(sidesOf(mode))
  const behind = $derived(!!log && !log.move.unknown && log.move.back > 0 && log.move.new === 0)
  const short = (id: string) => id.slice(0, 7)
  const count = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`

  $effect(() => {
    const args = [path, file, from, to] as const
    const within = inside
    void reads
    log = null
    error = ''
    // Nothing between one commit and itself, but what isn't committed in it still counts.
    if (!from || !to || (from === to && !within)) return
    let live = true
    SubmoduleLog(...args, within)
      .then((l) => {
        if (live) log = { ...l, new: l.new ?? [], back: l.back ?? [] }
      })
      .catch((e: unknown) => {
        if (live) error = errorText(e)
      })
    return () => {
      live = false
    }
  })

  async function update() {
    updating = true
    await session.run(() => UpdateSubmodule(path, file))
    updating = false
    reads += 1
  }
</script>

{#snippet commits(list: git.SubmoduleCommit[], total: number)}
  <ul class="moves">
    {#each list as c (c.id)}
      <li>
        <code>{short(c.id)}</code>
        <span class="subject">{c.subject}</span>
        <span class="by">{c.author} · {ago(c.when)}</span>
      </li>
    {/each}
  </ul>
  {#if total > list.length}<p class="more">and {count(total - list.length, 'more', 'more')}</p>{/if}
{/snippet}

{#snippet updateButton(title: string)}
  <button class="btn secondary" disabled={updating} {title} onclick={update}><Icon name="update" size={14} />{updating ? 'Updating…' : `Update ${name}`}</button>
{/snippet}

{#if error}
  <p class="said">The commits between couldn’t be read: {error}</p>
{:else if log?.move.unknown === 'not-checked-out'}
  <p class="said">It isn’t checked out here, so the commits between can’t be read. Update checks it out at the commit recorded for it.</p>
  {@render updateButton(`Initialize ${name} and check out the commit recorded for it`)}
{:else if log?.move.unknown}
  <p class="said">Its repository hasn’t got both commits, so the commits between can’t be read. Fetch in its tab to bring them.</p>
{:else if log}
  <div class="between" aria-label="Commits between">
    {#if log.new.length}
      <h3>{count(log.move.new, 'new commit', 'new commits')} <span class="where">in {sides.new}, not in {sides.old}</span></h3>
      {@render commits(log.new, log.move.new)}
    {/if}
    {#if log.back.length}
      <h3>{count(log.move.back, 'commit back', 'commits back')} <span class="where">in {sides.old}, not in {sides.new}</span></h3>
      {@render commits(log.back, log.move.back)}
    {/if}
  </div>
  {#if behind && inside}
    <p class="said">Staging it would take {log.move.back === 1 ? 'that commit' : 'those commits'} back. Update checks out the commit recorded here, as after a pull.</p>
    {@render updateButton(`Check out ${short(from)}, the commit recorded here`)}
  {/if}
  {#if insideSaid(log)}<p class="said">{insideSaid(log)}</p>{/if}
{/if}

<style>
  .said {
    margin: 0 0 10px;
    max-width: 60ch;
  }
  .between h3 {
    margin: 14px 0 6px;
    font-size: calc(13px * var(--ui-scale));
    font-weight: 600;
  }
  .where {
    font-weight: 400;
    color: var(--ink-soft);
  }
  .moves {
    list-style: none;
    margin: 0 0 6px;
    padding: 0;
    max-width: 90ch;
  }
  .moves li {
    display: flex;
    align-items: baseline;
    gap: 8px;
    padding: 3px 0;
    border-bottom: 1px solid var(--hairline);
  }
  .moves code {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    color: var(--ink-soft);
  }
  .subject {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .by {
    color: var(--ink-soft);
    white-space: nowrap;
    font-size: calc(12px * var(--ui-scale));
  }
  .more {
    margin: 0 0 10px;
    color: var(--ink-soft);
  }
  .between + :global(.btn),
  .said + :global(.btn) {
    margin-bottom: 10px;
  }
</style>
