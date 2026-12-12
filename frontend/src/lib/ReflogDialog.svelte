<script lang="ts">
  // Browses the reflog of HEAD or a branch: every place it pointed, newest first, with a way
  // back to each (show it in the graph, or start a branch there). The undo in the toolbar is
  // the action; this is the record.
  import { Reflog, Refs } from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
  import type * as git from '../../bindings/github.com/git-revenge/gitrevenge/internal/git/models.js'
  import { errorText } from './errors'
  import { relativeTime } from './graph/draw'
  import type { Ref } from './graph/rowCache'
  import Modal from './ui/Modal.svelte'
  import Icon from './ui/Icon.svelte'
  import Loading from './ui/Loading.svelte'
  import { tipLabel } from './versions'

  const capitalize = (s: string) => `${s[0].toUpperCase()}${s.slice(1)}`

  let {
    path,
    initialRef = 'HEAD',
    onReveal,
    onCreateBranch,
    onCompare,
    onClose,
  }: {
    path: string
    initialRef?: string
    onReveal: (commit: string) => void
    onCreateBranch: (commit: string) => void
    /** Compares the branch at this entry with now (#1040): branch is the reflog's branch, or ""
     * for HEAD's; label says what moved it away, "Before the rebase". */
    onCompare?: (branch: string, commit: string, label: string) => void
    onClose: () => void
  } = $props()

  // svelte-ignore state_referenced_locally
  let ref = $state(initialRef)
  let branches = $state<Ref[]>([])
  let entries = $state<git.ReflogEntry[] | null>(null)
  let error = $state('')
  const now = Date.now() / 1000

  $effect(() => {
    void Refs(path)
      .then((all) => (branches = ((all ?? []) as Ref[]).filter((r) => r.kind === 'local')))
      // The picker just lists fewer branches; the one opened still shows.
      .catch(() => {})
  })

  $effect(() => {
    const r = ref
    entries = null
    error = ''
    void Reflog(path, r)
      .then((res) => {
        if (r === ref) entries = res ?? []
      })
      .catch((e) => (error = errorText(e)))
  })
  import Empty from './ui/Empty.svelte'
</script>

<Modal title="Reflog" eyebrow="where it's been" width={820} {onClose}>
  <div class="bar">
    <label class="form-field">
      <span>Ref</span>
      <select bind:value={ref}>
        <option value="HEAD">HEAD</option>
        {#each branches as b (b.name)}<option value={'refs/heads/' + b.short}>{b.short}</option>{/each}
      </select>
    </label>
    {#if entries}<span class="meta">{entries.length.toLocaleString()} entries</span>{/if}
  </div>

  {#if error}
    <p class="error" role="alert">{error}</p>
  {:else if !entries}
    <Loading />
  {:else if entries.length === 0}
    <Empty note="no trail">No reflog for this ref. Git keeps reflogs for local refs it has moved, for 90 days by default.</Empty>
  {:else}
    <div class="list">
      <table>
        <thead>
          <tr><th scope="col">Entry</th><th scope="col">What happened</th><th scope="col">When</th><th scope="col">Commit</th><th><span class="visually-hidden">Actions</span></th></tr>
        </thead>
        <tbody>
          {#each entries as e, i (e.selector)}
            <tr>
              <td class="mono">{e.selector}</td>
              <td class="action" title={e.action}>{e.action}</td>
              <td class="mono when" title={new Date(e.time * 1000).toLocaleString()}>{e.time ? relativeTime(e.time, now) : ''}</td>
              <td class="mono">{e.commit.slice(0, 7)}</td>
              <td class="row-actions">
                <button class="btn sm quiet" onclick={() => onReveal(e.commit)} title="Show this commit in the graph"><Icon name="search" size={14} />Show</button>
                <button class="btn sm quiet" onclick={() => onCreateBranch(e.commit)} title="Start a branch at this commit"><Icon name="branch" size={14} />New branch…</button>
                {#if onCompare && i > 0 && e.commit !== entries?.[0]?.commit}
                  <button
                    class="btn sm quiet"
                    onclick={() => onCompare(ref.startsWith('refs/heads/') ? ref.slice(11) : '', e.commit, capitalize(tipLabel(entries?.[i - 1]?.action ?? '')))}
                    title="What became of its commits since"><Icon name="rebase" size={14} />Compare with now</button
                  >
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</Modal>

<style>
  .bar {
    display: flex;
    align-items: end;
    gap: 16px;
    margin-bottom: 12px;
  }

  .list {
    max-height: calc(60 * var(--vh));
    overflow: auto;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: calc(13px * var(--ui-scale));
  }

  th {
    position: sticky;
    top: 0;
    padding: 6px 8px;
    background: var(--paper);
    text-align: left;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    font-weight: 400;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ink-mute);
  }

  td {
    padding: 4px 8px;
    border-top: 1px dotted var(--paper-edge);
    vertical-align: middle;
  }

  .mono {
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    white-space: nowrap;
  }

  .when {
    color: var(--ink-mute);
  }

  .action {
    max-width: 320px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .row-actions {
    white-space: nowrap;
    text-align: right;
  }

  .error {
    color: var(--danger);
  }
</style>
