<script lang="ts">
  import { CloneShape, FoldStaged, Integrate, PreviewFold, PreviewMerge, PreviewRebase, RepoState } from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
  import NotDownloaded from './diff/NotDownloaded.svelte'
  import ShallowBand from './ShallowBand.svelte'
  import type * as app from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/models.js'
  import { errorText } from './errors'
  import { foldHeading, mergeChoices, mergeSummary, mergeVerb, placesNote, plural, rebaseVerb, type MergeHow } from './preview'
  import { session } from './session.svelte'
  import { toasts } from './toasts.svelte'
  import { versionsAsk } from './versionsAsk.svelte'
  import Icon from './ui/Icon.svelte'
  import Modal from './ui/Modal.svelte'

  /** What a merge or a rebase would do, shown before it runs (issue #595), or a fold of the
   * staged changes into an earlier commit, which is a rebase from it (#1238). */
  let {
    path,
    kind,
    target,
    label,
    current,
    stackParent = '',
    onClose,
    onEdit,
  }: {
    path: string
    kind: 'merge' | 'rebase' | 'fold'
    /** The ref or commit to merge in, or to rebase onto, or the commit to fold into. */
    target: string
    /** How the target is named to the user. */
    label: string
    /** The checked-out branch. */
    current: string
    /** For a fold, the checked-out branch's stack parent, as the graph knows it. */
    stackParent?: string
    onClose: () => void
    /** Opens the rebase editor for the commits after base. */
    onEdit: (base: string) => void
  } = $props()

  let merge = $state<app.MergePreview | null>(null)
  let rebase = $state<app.RebasePreview | null>(null)
  let failed = $state('')
  let how = $state<MergeHow | null>(null)
  let fold = $state(true)
  let edit = $state(false)

  // A shallow clone whose history stops before where the two part (#1006): more history comes
  // first, from the band shown here, and then the forecast is asked for again.
  let fetched = $state(0)
  let edgeSince = $state(0)
  let pastEdge = $derived(kind === 'merge' ? !!merge?.pastEdge : !!rebase?.pastEdge)
  $effect(() => {
    if (pastEdge && !edgeSince) void CloneShape(path).then((s) => (edgeSince = s?.shallow?.since ?? 0)).catch(() => {})
  })

  // In a partial clone the forecast may need files never downloaded (#1010): they come in one
  // download, shown here, and the forecast is asked for again. Stopped, the dialog goes on
  // without a forecast, as when one fails: the operation downloads what it needs itself.
  let downloaded = $state(0)
  let stopped = $state(false)
  let missing = $derived((kind === 'merge' ? merge?.missing : rebase?.missing) ?? [])
  let blind = $derived(!!failed || stopped)
  // A fold the backend won't do here (nothing staged now, an operation under way): it says why,
  // and there's nothing to offer. A merge or a rebase goes on without its forecast.
  let refused = $derived(kind === 'fold' && !!failed)

  // The dialog is useful without a forecast: it says so and still offers the operation.
  $effect(() => {
    void fetched
    void downloaded
    if (kind === 'merge') {
      void PreviewMerge(path, target)
        .then((p) => (merge = p))
        .catch((e) => (failed = errorText(e)))
    } else if (kind === 'fold') {
      void PreviewFold(path, target, stackParent)
        .then((p) => (rebase = p))
        .catch((e) => (failed = errorText(e)))
    } else {
      void PreviewRebase(path, target)
        .then((p) => (rebase = p))
        .catch((e) => (failed = errorText(e)))
    }
  })

  // A forecast with files missing has nothing else in it.
  let known = $derived(!missing.length)
  let choices = $derived(merge && known ? mergeChoices(merge, current, label) : [])
  let chosen = $derived(how ?? choices.find((c) => !c.off)?.how ?? 'no-ff')
  let conflicts = $derived((kind === 'merge' ? merge?.conflicts : rebase?.conflicts) ?? [])
  let unknown = $derived(blind || (kind === 'merge' ? !!merge?.unknown : !!rebase?.incomplete))
  let loaded = $derived(blind || ((kind === 'merge' ? !!merge : !!rebase) && known))
  let nothing = $derived(kind === 'merge' ? !!merge?.alreadyMerged : !!rebase && rebase.commitCount === 0)
  let fixups = $derived(rebase?.fixups ?? 0)
  // A fast-forward or a squash can't stop on these conflicts the way a merge commit does.
  let showConflicts = $derived(conflicts.length > 0 && !(kind === 'merge' && chosen === 'ff-only'))

  const short = (id: string) => id.slice(0, 7)

  function run() {
    // Closing takes the props away, so everything the operation needs is read first.
    const [repo, action, onto] = [path, kind, target]
    if (action === 'rebase' && edit) {
      onClose()
      onEdit(onto)
      return
    }
    const args = action === 'merge' ? [onto, chosen] : fold && fixups > 0 ? [onto, 'autosquash'] : [onto]
    const expected = showConflicts
    const [branch, name, parent] = [current, label, stackParent]
    onClose()
    if (action === 'fold') {
      // The old version is where the branch was: its reflog's last tip before the rebase is the
      // fixup! commit's.
      void FoldStaged(repo, onto, parent)
        .then((before) =>
          toasts.show(`Folded the staged changes into ${name}.`, { label: 'What changed?', run: () => versionsAsk.show({ path: repo, branch, oldTip: before, oldLabel: 'Before the fold' }) }),
        )
        .catch(async (e: unknown) => {
          // As for a rebase: stopping on the conflicts it named is for the operation strip.
          const state = expected ? await RepoState(repo).catch(() => null) : null
          if (!state?.conflicts?.length) session.error = errorText(e)
        })
      return
    }
    void Integrate(repo, action, args)
      .then(() => {
        // A rebase that ran to the end: what became of the branch's commits (#1040).
        if (action === 'rebase' && branch) toasts.show(`Rebased ${branch} onto ${name}.`, { label: 'What changed?', run: () => versionsAsk.show({ path: repo, branch, oldTip: '', oldLabel: '' }) })
      })
      .catch(async (e: unknown) => {
      // Stopping on the conflicts the preview named is what was asked for, not an error: the
      // operation strip takes over from here.
      const state = expected ? await RepoState(repo).catch(() => null) : null
      if (!state?.conflicts?.length) session.error = errorText(e)
    })
  }
</script>

<Modal
  title={kind === 'merge' ? `Merge ${label} into ${current}` : kind === 'fold' ? `Fold the staged changes into ${label}` : `Rebase ${current} onto ${label}`}
  eyebrow="before it happens"
  width={620}
  {onClose}
>
  <form
    class="preview"
    onsubmit={(e) => {
      e.preventDefault()
      if (loaded && !nothing && !pastEdge && !refused) run()
    }}
  >
    {#if missing.length && !failed}
      {#key missing.join()}
        <NotDownloaded
          {path}
          inline
          ids={missing}
          about="the files both sides changed"
          onDone={() => {
            stopped = false
            downloaded += 1
          }}
          onStopped={() => (stopped = true)}
        />
      {/key}
    {/if}
    {#if !loaded}
      {#if known}<p class="form-note" role="status">Working out what this would do…</p>{/if}
    {:else if refused}
      <!-- A fold that can't be done here, as things stand now: the backend says why. -->
      <p class="form-note" role="alert">{failed}</p>
    {:else if pastEdge}
      <ShallowBand
        {path}
        since={edgeSince}
        why="This shallow clone's history stops before where {current} and {label} part, so git would take them for unrelated histories{kind === 'rebase'
          ? ' and write again every commit it has'
          : ''}. Fetch more of the history first."
        onFetched={() => (fetched += 1)}
      />
    {:else if nothing}
      <p class="form-note" role="status">
        {#if kind === 'merge'}<span class="mono">{current}</span> already has everything in <span class="mono">{label}</span>. There's nothing to merge.{:else}<span class="mono">{current}</span>
          has no commits that <span class="mono">{label}</span> doesn't. There's nothing to rebase.{/if}
      </p>
    {:else}
      {#if merge && known}
        <div class="how">
          <span class="meta">How</span>
          <span class="segmented" role="group" aria-label="How to merge">
            {#each choices as c (c.how)}
              <button type="button" aria-pressed={chosen === c.how} disabled={c.off} title={c.why || undefined} onclick={() => (how = c.how)}>{c.label}</button>
            {/each}
          </span>
        </div>
        {#each choices.filter((c) => c.off) as c (c.how)}
          <p class="form-note off">{c.why}</p>
        {/each}
      {/if}

      {#if unknown}
        <div class="card">
          <div class="head">
            <Icon name="info" size={20} />
            <strong>{kind === 'rebase' && rebase?.incomplete && !blind ? 'Not every commit could be checked' : "Conflicts couldn't be checked ahead of time"}</strong>
          </div>
          <p class="form-note">
            {kind === 'rebase' && rebase?.incomplete && !blind ? 'None of the commits that were tried conflict.' : ''} If there are any, the {kind} stops and shows them, and you can resolve them or abort.
          </p>
        </div>
      {:else if showConflicts}
        <div class="card warn" role="status">
          <div class="head">
            <span class="ic warn"><Icon name="warning" size={20} /></span>
            <strong>
              {#if rebase?.stopsOnStaged}The staged changes won’t apply to {label} as it is: {plural(conflicts.length, 'file conflicts', 'files conflict')}{:else if rebase}It will stop at commit
                {rebase.stopsAtNumber || ''}: {plural(conflicts.length, 'file conflicts', 'files conflict')}{:else}{plural(conflicts.length, 'file', 'files')} will conflict{/if}
            </strong>
            <span class="form-note">checked without touching your files</span>
          </div>
          {#if rebase?.stopsAt}
            <p class="at"><span class="mono sha">{short(rebase.stopsAt)}</span> {rebase.stopsAtSubject}</p>
          {/if}
          <ul class="rows">
            {#each conflicts as c (c.path)}
              <li>
                <span class="mono path" title={c.path}>{c.path}</span>
                {#if c.places}<span class="form-note">{placesNote(c)}</span>{/if}
              </li>
            {/each}
          </ul>
          <p class="form-note">
            {#if kind === 'fold'}{rebase?.stopsOnStaged ? 'A commit after it changed the same lines. ' : ''}You'll resolve them in the conflict tool, then continue, or abort to have the
              changes staged again.{:else if merge && chosen === 'squash'}You'll resolve them in your files before you commit.{:else}You'll resolve them in the conflict tool, then continue.
              Nothing is committed until you do.{/if}
            {#if rebase}Later commits may conflict too: they can't be tried until this one is settled.{/if}
          </p>
        </div>
      {:else}
        <div class="card ok" role="status">
          <div class="head">
            <span class="ic ok"><Icon name="check" size={20} /></span>
            <strong>No conflicts expected</strong>
            <span class="form-note">{rebase ? 'each commit was tried on top of the one before it' : 'checked without touching your files'}</span>
          </div>
        </div>
      {/if}

      {#if !known}
        <!-- Stopped before the forecast: nothing more is known. -->
      {:else if merge}
        <section>
          <h3 class="meta">Coming in · {plural(merge.commitCount, 'commit', 'commits')} · {plural(merge.files, 'file', 'files')}</h3>
          <ul class="rows scroll">
            {#each merge.commits as c (c.id)}
              <li><span class="mono sha">{short(c.id)}</span><span class="subject">{c.subject}</span><span class="form-note who">{c.author}</span></li>
            {/each}
            {#if merge.commitCount > (merge.commits?.length ?? 0)}<li class="form-note">and {(merge.commitCount - (merge.commits?.length ?? 0)).toLocaleString()} more</li>{/if}
          </ul>
        </section>
        <p class="form-note">{mergeSummary(merge, chosen, current, label)}</p>
      {:else if rebase}
        <section>
          <h3 class="meta">
            {#if kind === 'fold'}{foldHeading(rebase)}{:else}{rebase.upToDate
                ? `${plural(rebase.commitCount, 'commit', 'commits')} already on top of ${label}`
                : `${plural(rebase.commitCount, 'commit', 'commits')} will be written again, oldest first`}{/if}
          </h3>
          <ol class="rows scroll">
            {#each rebase.commits as c, i (c.id)}
              <li class={[(c.id === rebase.stopsAt || (rebase.stopsOnStaged && i === 0)) && 'stops']}>
                <span class="meta n">{i + 1}</span><span class="mono sha">{short(c.id)}</span><span class="subject">{c.subject}</span>
                {#if kind === 'fold' && i === 0}<span class="tag plum">gets {plural(rebase.staged ?? 0, 'staged file', 'staged files')}</span>{/if}
                {#if c.fixupOf}<span class="tag plum">fixup</span>{/if}
                {#if c.id === rebase.stopsAt || (rebase.stopsOnStaged && i === 0)}<span class="tag stop">stops here</span>{/if}
              </li>
            {/each}
            {#if rebase.commitCount > (rebase.commits?.length ?? 0)}<li class="form-note">and {(rebase.commitCount - (rebase.commits?.length ?? 0)).toLocaleString()} more</li>{/if}
          </ol>
        </section>

        {#if kind === 'fold'}
          {#if rebase.unstaged}
            <p class="form-note">Your unstaged changes are set aside while it runs, and put back after.</p>
          {/if}
        {:else}
          <div class="card warm">
            {#if fixups > 0}
              <label class="form-check"
                ><input type="checkbox" bind:checked={fold} disabled={edit} /> Fold the {plural(fixups, 'fixup', 'fixups')} into the {fixups === 1 ? 'commit it names' : 'commits they name'}</label
              >
            {/if}
            <label class="form-check"><input type="checkbox" bind:checked={edit} /> Let me reorder, reword or drop commits first</label>
          </div>
        {/if}

        {#if rebase.pushed}
          <div class="card danger">
            <div class="head">
              <span class="ic danger"><Icon name="warning" size={20} /></span>
              <strong>This branch is already pushed</strong>
            </div>
            <p>
              Its commits get new ids, so <span class="mono">{rebase.upstream}</span> will need a force push afterwards. Anyone who has it will need to reset to yours.
            </p>
          </div>
        {/if}
      {/if}
    {/if}

    <div class="form-actions">
      <button type="button" class="btn quiet" onclick={onClose}>{nothing || refused ? 'Close' : 'Cancel'}</button>
      {#if !nothing && !refused}
        <button type="submit" class="btn lg primary" disabled={!loaded || pastEdge}>
          {#if kind === 'fold'}Fold into {label}{:else if !loaded || blind || pastEdge}{kind === 'merge' ? 'Merge' : 'Rebase'}{:else if merge}{mergeVerb(merge, chosen, current)}{:else if rebase}{rebaseVerb(
              rebase,
              edit,
            )}{/if}
          <span class="arrow" aria-hidden="true">→</span>
        </button>
      {/if}
    </div>
  </form>
</Modal>

<style>
  .preview {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .how {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .off {
    margin-top: -8px;
  }

  h3 {
    margin: 0 0 6px;
    font-weight: 400;
  }

  .mono {
    font-family: var(--font-mono);
    font-size: calc(13px * var(--ui-scale));
  }

  .card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 14px;
    border: 1px solid var(--paper-edge);
    border-radius: var(--r-md);
  }

  .card p {
    margin: 0;
  }

  .card.warn {
    border-color: var(--warning);
    background: var(--warning-wash);
  }

  .card.ok {
    border-color: var(--success);
    background: var(--success-wash);
  }

  .card.danger {
    border-color: var(--danger);
    background: var(--danger-wash);
    color: var(--ink-soft);
  }

  .card.warm {
    border: none;
    background: var(--paper-warm);
  }

  .head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 10px;
  }

  .head strong {
    font-weight: 600;
    color: var(--ink);
  }

  .ic {
    display: inline-flex;
  }

  .ic.warn {
    color: var(--warning);
  }

  .ic.ok {
    color: var(--success);
  }

  .ic.danger {
    color: var(--danger);
  }

  .at {
    display: flex;
    gap: 10px;
    align-items: baseline;
  }

  .rows {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rows.scroll {
    max-height: 200px;
    overflow-y: auto;
  }

  .rows li {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 32px;
    border-top: 1px dashed var(--hairline);
  }

  .rows li:first-child {
    border-top: none;
  }

  .sha {
    flex: none;
    color: var(--ink-mute);
  }

  .n {
    flex: none;
    width: 22px;
  }

  .subject,
  .path {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .who {
    flex: none;
    max-width: 30%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .stops .subject {
    color: var(--ink);
    font-weight: 500;
  }

  .tag.stop {
    background: var(--warning-wash);
    color: var(--warning);
  }

  .arrow {
    font-family: var(--font-hand);
    font-size: calc(22px * var(--motif-hand-scale) * var(--ui-scale));
    line-height: 1;
  }
</style>
