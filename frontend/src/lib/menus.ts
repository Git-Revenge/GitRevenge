import { FetchBranch, SetBranchPushRemote, DeleteBranchAndWorktree, DeleteStack, PushStack, RebaseStack, RestoreStack, StackDeletePlan, StackPushPlan, Unstack, UpdateStack, BranchAction, BranchCaseTwin, BranchMergeState, HideBranch, SetBlameSkip, Integrate, MarkBranchKind, Pull, PullBranch, PushBranch, PushRef, Refs, Restack, SetGraphFocus, SetStackParent, StashAction, Worktrees } from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
import { CONFIRM_DELETE, CONFIRM_FORCE_PUSH, KINDS, kindWarning } from './branchKinds'
import type { MenuItem } from './ContextMenu.svelte'
import type * as app from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/models.js'
import type * as git from '../../bindings/github.com/git-revenge/gitrevenge/internal/git/models.js'
import type { DialogSpec } from './Dialog.svelte'
import type { Ref, Row } from './graph/rowCache'
import { errorText } from './errors'
import { session } from './session.svelte'
import { toasts } from './toasts.svelte'
import { openInBrowser, copyText } from './native'
import { remoteBranchHint, type RefExtras } from './branchWeb'
import { ago, earlierTips } from './versions'
import { linkStore } from './links/links.svelte'
import { loadSkip, placeText } from './diff/skips'
import { copyAsPatches, EDGE_REASON, type PatchStart } from './patches'

/** What the menus need from the view that opens them. */
export interface MenuContext {
  path: string
  /** The checked-out branch, or "" when HEAD is detached. */
  current: () => string
  openDialog: (spec: DialogSpec) => void
  /** Opens the interactive rebase editor for the commits after base, with any commits named
   * in squash starting squashed into the oldest of them (#1020). */
  openRebase: (base: string, squash?: string[]) => void
  /** Opens the preview of merging target into the checked-out branch, or of rebasing that
   * branch onto it. label is how target is named to the user. */
  openPreview: (kind: 'merge' | 'rebase', target: string, label: string) => void
  /** Opens the reflog browser on a ref ("HEAD" or refs/heads/…). */
  openReflog: (ref: string) => void
  /** Opens the dialog that starts a bisect with this commit as the bad one; absent while one
   * is already running. */
  openBisect?: (bad: string) => void
  /** Opens the card about a commit's author; absent where there's no graph to put it by. */
  openAuthor?: (row: Row) => void
  /** Opens Save as patches (#1021); absent where there's no dialog to open. */
  openPatches?: (start: PatchStart) => void
  /** Opens Save as an archive (#936) for rev, named label; absent where there's no dialog to
   * open. */
  openArchive?: (rev: string, label: string) => void
  /** Compares two versions of branch (#1040): oldTip against its tip now; absent where
   * there's no panel to show it. */
  compareVersions?: (branch: string, oldTip: string, oldLabel: string) => void
  /** Opens Compare two versions, starting on branch. */
  pickVersions?: (branch: string) => void
  /** Opens the preview of folding the staged changes into commit (#1238), named label; absent
   * where there's no dialog to open. */
  openFold?: (commit: string, label: string) => void
  /** Commits the staged changes as a fixup! for commit (#1238). */
  commitFixup?: (commit: string) => void
  /** Called once a commit goes on or off the list blame looks past (#1418), so an open blame
   * view reads it again; absent where nothing can be told, and then the menu doesn't offer it. */
  skipsChanged?: () => void
}

/**
 * Fold the staged changes into this commit… and Commit them as a fixup for it (#1238): on the
 * checked-out branch's commits, while something is staged. fold says what the backend found
 * (FoldTarget); without it, or off the branch, neither is offered. A fold that can't be done
 * there, or a commit that can't be made now, is offered off with the reason.
 */
export function foldItems(row: Row, ctx: MenuContext, fold?: app.FoldTarget | null): MenuItem[] {
  if (!fold?.on || !ctx.openFold || row.parents > 1) return []
  const why = fold.why || fold.foldWhy
  return [
    {
      label: 'Fold the staged changes into this commit…',
      icon: 'rebase',
      separator: true,
      ...(why ? { disabled: true, hint: why } : { hint: fold.head ? 'Amends it, keeping its message' : undefined }),
      run: () => ctx.openFold?.(row.id, row.id.slice(0, 7)),
    },
    {
      label: 'Commit the staged changes as a fixup for it',
      icon: 'commit',
      ...(fold.why ? { disabled: true, hint: fold.why } : {}),
      run: () => ctx.commitFixup?.(row.id),
    },
  ]
}

/** Compare with an earlier version ▸, for a local branch (#1040): its tips from before a
 * rebase, an amend or a reset, its upstream when it's moved apart, and Pick two versions…. */
export function compareItem(ref: Ref, ctx: MenuContext, extras?: RefExtras): MenuItem[] {
  // Without the extras the reflog isn't known: say nothing rather than "nothing to compare".
  if (ref.kind !== 'local' || !ctx.compareVersions || !extras) return []
  const tips = earlierTips(extras?.reflog ?? [])
  const items: MenuItem[] = tips.map((t) => ({ label: `${t.said} · ${ago(t.time)}`, hint: t.commit.slice(0, 7), run: () => ctx.compareVersions?.(ref.short, t.commit, t.said) }))
  if (ref.upstream && ref.ahead + ref.behind > 0) items.push({ label: ref.upstream, icon: 'remote', run: () => ctx.compareVersions?.(ref.short, ref.upstream, ref.upstream) })
  if (!items.length) {
    return [{ label: 'Compare with an earlier version', icon: 'rebase', disabled: true, hint: 'It hasn’t been rebased, amended or reset, and its upstream has the same commits.' }]
  }
  items.push({ label: 'Pick two versions…', separator: true, run: () => ctx.pickVersions?.(ref.short) })
  return [{ label: 'Compare with an earlier version', icon: 'rebase', items }]
}

/** Copy as a patch and Save as patches, up to here, for one commit (#1021). A merge offers
 * neither: format-patch leaves merges out. A shallow clone's edge commit says why not. */
function patchItems(row: Row, ctx: MenuContext): MenuItem[] {
  if (row.parents > 1 || !ctx.openPatches) return []
  const short = row.id.slice(0, 7)
  const edge = row.edge ? { disabled: true, hint: EDGE_REASON } : {}
  return [
    { label: 'Copy as a patch', icon: 'copy', separator: true, ...edge, run: () => copyAsPatches(ctx.path, { since: '', tip: row.id, last: 1, ids: [] } as git.PatchRevs, short, ctx.openDialog) },
    { label: 'Save as patches, up to here…', icon: 'file', ...edge, run: () => ctx.openPatches?.({ kind: 'commit', tip: row.id, subject: row.subject }) },
  ]
}

/** Save as an archive… (#936): a merge too, since an archive is a commit's files. */
function archiveItems(rev: string, label: string, text: string, ctx: MenuContext): MenuItem[] {
  return ctx.openArchive ? [{ label: text, icon: 'package', run: () => ctx.openArchive?.(rev, label) }] : []
}

/**
 * Skip this commit in blame, or Stop skipping it (#1418). place is what the backend says about
 * the lists (BlameSkipPlace). A merge isn't offered: blame seldom names one. One that's listed
 * can still come off.
 */
export function skipItems(row: Row, ctx: MenuContext, place?: git.SkipPlace | null): MenuItem[] {
  if (!place || !ctx.skipsChanged || place.why === 'bare' || (row.parents > 1 && !place.listed)) return []
  const why = placeText(place)
  return [
    {
      label: place.listed ? 'Stop skipping this commit in blame' : 'Skip this commit in blame',
      icon: 'hop',
      ...(why ? { disabled: true, hint: why } : { hint: place.listed ? `Takes it out of ${place.file}` : `Adds it to ${place.file}` }),
      run: () => setBlameSkip(row.id, !place.listed, ctx),
    },
  ]
}

async function setBlameSkip(id: string, skip: boolean, ctx: MenuContext) {
  const { path } = ctx
  const short = id.slice(0, 7)
  const done = await session.run(() => SetBlameSkip(path, id, skip))
  if (!done) return
  ctx.skipsChanged?.()
  if (!skip) {
    toasts.show(`Blame no longer skips ${short}. The change to ${done.file} is yours to commit.`)
    return
  }
  const off = loadSkip(path, localStorage) ? '' : ' Skip commits is off in the blame view, so it still shows there.'
  toasts.show(`Blame now skips ${short}. The change to ${done.file} is yours to commit.${off}`, { label: 'Undo', run: () => setBlameSkip(id, false, ctx) })
}

/** Joins groups of items, drawing a rule between non-empty groups. */
export function groups(...lists: MenuItem[][]): MenuItem[] {
  const out: MenuItem[] = []
  const seen = new Set<string>()
  for (const list of lists) {
    let rule = out.length > 0
    for (const item of list) {
      rule ||= !!item.separator
      // A commit's menu combines its refs' items, and a branch and its remote offer the same
      // Mark and Hide. A dropped item's rule passes to the next one.
      if (seen.has(item.label)) continue
      seen.add(item.label)
      out.push(rule ? { ...item, separator: true } : item)
      rule = false
    }
  }
  return out
}

const integrate = (path: string, action: string, ...args: string[]) => () =>
  session.run(() => Integrate(path, action, args))

/** Merge and rebase items for integrating target (a ref name or commit) with the current
 * branch. Each opens a preview of what it would do: nothing runs from the menu itself. */
function integrateItems(ctx: MenuContext, target: string, label: string): MenuItem[] {
  const cur = ctx.current()
  if (!cur) return []
  return [
    { label: `Merge ${label} into ${cur}…`, icon: 'merge', run: () => ctx.openPreview('merge', target, label) },
    { label: `Rebase ${cur} onto ${label}…`, icon: 'rebase', run: () => ctx.openPreview('rebase', target, label) },
  ]
}

/** Runs a backend call for a dialog: an error message keeps the dialog open. */
async function attempt(fn: () => Promise<unknown>): Promise<string | void> {
  try {
    await fn()
  } catch (e) {
    return errorText(e)
  }
}

const branch = (path: string, action: string, ...args: string[]) => BranchAction(path, action, args)

/** Warns, as a branch name is typed, when it differs from an existing branch only by letter
 * case. except is the branch being renamed. */
const caseWarning =
  (path: string, except = '') =>
  async (v: Record<string, string | boolean>) => {
    const name = String(v.name ?? '').trim()
    const twin = name ? await BranchCaseTwin(path, name, except) : ''
    if (!twin) return ''
    const what = twin.endsWith('/') ? 'A folder in this name differs' : 'This name differs'
    return `${what} from ${twin} only by letter case. Windows and macOS can't keep the two apart, so git there can mix them up.`
  }

/** Whether a branch's work is on another branch (git.BranchMerge in Go). */
export interface BranchMerge {
  target: string
  how: string
  unmerged: number
}

/** Confirms deleting a local branch. If its work is known to be on another branch there's
 * nothing to force; otherwise it takes a tick, and says what would be lost if it can. */
export function deleteBranchDialog(path: string, ref: Ref, merge: BranchMerge | null): DialogSpec {
  const warning = kindWarning(ref.short, ref.branchKind, CONFIRM_DELETE)
  const text = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' ')
  const title = `Delete branch ${ref.short}?`
  if (merge?.how) {
    const landed = merge.how === 'squashed' ? `Its changes are already on ${merge.target}, from a squash or a rebase.` : `It's already merged into ${merge.target}.`
    return { title, message: text(warning, landed), submit: 'Delete', danger: !!warning, run: () => attempt(() => branch(path, 'delete', ref.short, 'true')) }
  }
  const losing = merge?.target && merge.unmerged ? `${merge.unmerged === 1 ? '1 commit is' : `${merge.unmerged} commits are`} not on ${merge.target}.` : 'The branch is removed locally. Its commits stay reachable from other branches if merged.'
  return {
    title,
    message: text(warning, losing),
    fields: [{ key: 'force', label: 'Delete even if it has unmerged commits', type: 'checkbox' }],
    submit: 'Delete',
    danger: true,
    run: (v) => attempt(() => branch(path, 'delete', ref.short, v.force ? 'true' : '')),
  }
}

/** The fields of git.Worktree that deleting a branch needs. */
export interface BranchWorktree {
  path: string
  main: boolean
  prunable: boolean
}

/** Confirms deleting a branch that's checked out in another worktree. A linked worktree goes
 * with it; the main one can't be removed, so that dialog offers to open it instead. */
export function deleteWorktreeBranchDialog(path: string, ref: Ref, tree: BranchWorktree, merge: BranchMerge | null): DialogSpec {
  if (tree.main) {
    return {
      title: `${ref.short} is checked out in the main worktree`,
      message: `Git won't delete a branch that's checked out, and the main worktree at ${tree.path} can't be removed. Open it and switch to another branch there first.`,
      submit: 'Open the main worktree',
      run: () => attempt(() => session.open(tree.path)),
    }
  }
  const warning = kindWarning(ref.short, ref.branchKind, CONFIRM_DELETE)
  const where = tree.prunable ? `Its worktree's folder, ${tree.path}, is already gone, so only git's record of it goes.` : `It's checked out in the worktree at ${tree.path}, and that folder is deleted too.`
  const landed = merge?.how ? (merge.how === 'squashed' ? `Its changes are already on ${merge.target}, from a squash or a rebase.` : `It's already merged into ${merge.target}.`) : ''
  const losing = !merge?.how && merge?.target && merge.unmerged ? `${merge.unmerged === 1 ? '1 commit is' : `${merge.unmerged} commits are`} not on ${merge.target}.` : ''
  return {
    title: `Delete ${ref.short} and its worktree?`,
    message: [warning, where, landed, losing].filter(Boolean).join(' '),
    fields: [
      ...(tree.prunable ? [] : [{ key: 'changes', label: 'Delete even if the worktree has uncommitted changes', type: 'checkbox' as const }]),
      ...(merge?.how ? [] : [{ key: 'commits', label: 'Delete even if it has unmerged commits', type: 'checkbox' as const }]),
    ],
    submit: 'Delete both',
    danger: true,
    run: (v) =>
      attempt(async () => {
        await session.closeRemoved(tree.path, await DeleteBranchAndWorktree(path, ref.short, !!v.changes, !!merge?.how || !!v.commits))
      }),
  }
}

/** The Push item's label. Without an upstream the backend chooses the remote, so it isn't named here.
 * An upstream with no slash is a local branch, which Push doesn't go to. */
/** Where Push sends a branch, in its label. With the push plan (#927), that's where git's
 * rules and the Pushing settings send it; without one, its upstream. */
function pushLabel(ref: Ref, plan?: git.PushPlan): string {
  if (plan && !plan.refusal && !plan.ask && plan.remote) {
    return `Push ${ref.short} to ${plan.ref === ref.short ? plan.remote : `${plan.remote}/${plan.ref}`}`
  }
  if (plan?.ask) return `Push ${ref.short}…`
  const slash = ref.upstream.indexOf('/')
  if (slash < 0) return `Push ${ref.short}`
  const sameName = ref.upstream.slice(slash + 1) === ref.short
  return `Push ${ref.short} to ${sameName ? ref.upstream.slice(0, slash) : ref.upstream}`
}

const push = (path: string, remote: string, kind: string, name: string) => () => session.run(() => PushRef(path, remote, kind, name))

/** Hide or unhide a branch by its name without the remote, so origin/wip and wip go
 * together. */
function hideItem(ctx: MenuContext, ref: Ref, name: string): MenuItem {
  return {
    label: ref.hidden ? `Unhide ${name}` : `Hide ${name}`,
    icon: 'eye',
    run: () => session.run(() => HideBranch(ctx.path, name, !ref.hidden)),
  }
}

/** Focus the graph on a branch (named without its remote), or on the stack it's in. Focus is
 * one at a time, so a focused branch only offers to end it. */
function focusItems(ctx: MenuContext, ref: Ref, name: string): MenuItem[] {
  const focus = (branch: string, stack: boolean) => () => session.run(() => SetGraphFocus(ctx.path, branch, stack))
  if (ref.focused) return [{ label: 'Stop focusing', icon: 'focus', run: focus('', false) }]
  return [
    { label: `Focus on ${name}`, icon: 'focus', run: focus(name, false) },
    ...(ref.stackSize && ref.kind === 'local' ? [{ label: `Focus on the stack of ${name}`, icon: 'focus' as const, run: focus(name, true) }] : []),
  ]
}

/** Mark a branch (named without its remote) as one of the kinds, or ordinary. */
function markItem(ctx: MenuContext, ref: Ref, name: string): MenuItem {
  return {
    label: `Mark ${name} as…`,
    icon: 'tag',
    run: () =>
      ctx.openDialog({
        title: `Mark ${name}`,
        message: 'Kinds change how a branch looks and is treated, in this repository on this computer. Settings, This repository, has the patterns.',
        fields: [
          {
            key: 'kind',
            label: 'Kind',
            type: 'select',
            value: ref.branchKind ?? '',
            options: [{ value: '', label: 'Ordinary branch' }, ...Object.entries(KINDS).map(([value, k]) => ({ value, label: k.label }))],
          },
        ],
        submit: 'Mark',
        run: (v) => attempt(() => MarkBranchKind(ctx.path, name, String(v.kind))),
      }),
  }
}

/** Set which branch a local branch is stacked on, or let Git Revenge work it out. */
function stackItem(ctx: MenuContext, ref: Ref): MenuItem {
  return {
    label: `Stack ${ref.short} on…`,
    icon: 'stack',
    run: async () => {
      const refs = ((await session.run(() => Refs(ctx.path))) as Ref[] | undefined) ?? []
      const others = refs.filter((r) => r.kind === 'local' && r.short !== ref.short).map((r) => r.short)
      ctx.openDialog({
        title: `${ref.short} is stacked on`,
        message: 'Git Revenge works this out from history. Set it here when the guess is wrong; it stays on this computer.',
        fields: [
          {
            key: 'parent',
            label: 'Parent branch',
            type: 'select',
            value: '\u0000auto',
            options: [
              { value: '\u0000auto', label: `Detect automatically${ref.stackParent ? ` (now ${ref.stackParent})` : ''}` },
              { value: '', label: 'Not stacked' },
              ...others.map((n) => ({ value: n, label: n })),
            ],
          },
        ],
        submit: 'Save',
        run: (v) => {
          const parent = String(v.parent)
          const auto = parent === '\u0000auto'
          return attempt(() => SetStackParent(ctx.path, ref.short, auto ? '' : parent, auto))
        },
      })
    },
  }
}

/** The dialog for setting a branch's upstream: any name git accepts, with the remote branches
 * it knows about as suggestions. Empty stops tracking. */
export function upstreamDialog(path: string, ref: Ref, refs: Ref[]): DialogSpec {
  return {
    title: `Upstream for ${ref.short}`,
    message: `${ref.upstream ? `Currently tracking ${ref.upstream}.` : 'Not tracking a remote branch.'} Leave this empty to stop tracking.`,
    fields: [
      {
        key: 'upstream',
        label: 'Track',
        type: 'combobox',
        value: ref.upstream,
        placeholder: 'origin/main',
        suggestions: refs.filter((r) => r.kind === 'remote').map((r) => r.short),
      },
    ],
    submit: 'Save',
    run: (v) => attempt(() => branch(path, 'upstream', ref.short, String(v.upstream).trim())),
  }
}

/** "Open ABC-1234 in Jira" for each smart link a branch name matches, first in its menu. */
export function linkItems(path: string, name: string): MenuItem[] {
  return linkStore
    .linker(path)
    .find(name, 'branches')
    .filter((m) => m.rule)
    .map((m) => ({ label: `Open ${m.text} in ${m.rule}`, icon: 'external' as const, run: () => openInBrowser(m.href) }))
}

/** A remote branch's pages on its forge (#922), under the host's name so it's clear they leave
 * the app. Left out, not greyed, without a web address: the remote's own menu explains that.
 * Nothing here starts a pull or merge request. */
export function webItems(short: string, e: RefExtras | undefined): MenuItem[] {
  const web = e?.web
  if (!e || !web?.branch) return []
  const items: MenuItem[] = [
    { label: `${short} on ${e.host}`, heading: true, disabled: true },
    { label: `Open ${short}`, icon: 'external', run: () => openInBrowser(web.branch) },
  ]
  for (const b of web.bases ?? []) {
    if (!b.compare) continue
    const compare = b.compare
    items.push({ label: `Compare ${short} with ${b.remote}/${b.branch}`, icon: 'external', run: () => openInBrowser(compare) })
  }
  items.push({
    label: `Copy ${short}'s web link`,
    icon: 'copy',
    hint: web.branch,
    run: () => {
      void copyText(web.branch)
      toasts.show(`Copied the link to ${short}.`)
    },
  })
  return items
}

/** Always push … to ▸ (#927): one branch pushing to another remote than the rest
 * (branch.<name>.pushRemote), or back to where the rest go. */
export function pushRemoteItem(path: string, ref: Ref, remotes: string[]): MenuItem[] {
  if (ref.kind !== 'local' || remotes.length === 0) return []
  const to = (remote: string) => () => session.run(() => SetBranchPushRemote(path, ref.short, remote))
  return [
    {
      label: `Always push ${ref.short} to`,
      icon: 'push',
      hint: ref.pushRemote ? `${ref.pushRemote}, for this branch alone` : 'Where the rest go',
      items: [
        ...remotes.map((r) => ({ label: r, icon: ref.pushRemote === r ? ('check' as const) : undefined, run: to(r) })),
        { label: 'Where the rest go', separator: true, icon: ref.pushRemote ? undefined : ('check' as const), run: to('') },
      ],
    },
  ]
}

/** Menu items for one ref (branch, remote branch, tag or stash). extras are what its menu
 * reads as it opens (branchWeb.ts): its pages on the forge, and for a remote branch, how far it
 * is from the default branch and who tracks it. */
export function refItems(ref: Ref, ctx: MenuContext, extras?: RefExtras): MenuItem[] {
  const { path, openDialog } = ctx
  switch (ref.kind) {
    case 'local':
      return groups(
        linkItems(path, ref.short),
        webItems(ref.upstream, extras),
        [
          // The checked-out branch keeps these items, disabled, so the menu's shape doesn't shift.
          // Git won't check out a branch that's in another worktree, so that one goes there instead.
          ref.worktree
            ? { label: `Open the worktree of ${ref.short}`, icon: 'worktree', run: () => session.open(ref.worktree!) }
            : { label: `Checkout ${ref.short}`, icon: 'branch', disabled: ref.head, run: () => session.run(() => branch(path, 'checkout', ref.short)) },
          ...(ref.head ? [] : integrateItems(ctx, ref.short, ref.short)),
          // On the checked-out branch this is the toolbar's Pull. On any other it only moves the
          // branch, so it's safe beside uncommitted changes. Git won't move a branch another
          // worktree has checked out.
          ...(ref.worktree || !ref.upstream || ref.gone
            ? []
            : [{ label: `Pull ${ref.short}`, icon: 'pull' as const, run: () => session.run(() => (ref.head ? Pull(path, '') : PullBranch(path, ref.short))) }]),
          { label: pushLabel(ref, extras?.plan), icon: 'push', hint: extras?.plan?.refusal || undefined, run: () => session.run(() => PushBranch(path, ref.short)) },
          ...pushRemoteItem(path, ref, extras?.remotes ?? []),
        ],
        [
          {
            label: `Rename ${ref.short}…`,
            icon: 'edit',
            run: () =>
              openDialog({
                title: `Rename branch ${ref.short}`,
                fields: [{ key: 'name', label: 'New name', value: ref.short }],
                submit: 'Rename',
                warn: caseWarning(path, ref.short),
                run: (v) => attempt(() => branch(path, 'rename', ref.short, String(v.name).trim())),
              }),
          },
          {
            label: `Reflog of ${ref.short}…`,
            icon: 'history',
            run: () => ctx.openReflog(`refs/heads/${ref.short}`),
          },
          {
            label: `Set upstream of ${ref.short}…`,
            icon: 'remote',
            run: async () => {
              const refs = ((await session.run(() => Refs(path))) ?? []) as Ref[]
              openDialog(upstreamDialog(path, ref, refs))
            },
          },
        ],
        [
          ...(ctx.openPatches ? [{ label: `Save ${ref.short} as patches…`, icon: 'file' as const, run: () => ctx.openPatches?.({ kind: 'branch', branch: ref.short, stackParent: ref.stackParent }) }] : []),
          ...archiveItems(ref.short, ref.short, `Save ${ref.short} as an archive…`, ctx),
          ...compareItem(ref, ctx, extras),
        ],
        // Restacking is for work still to land: a branch already merged only needs deleting.
        ref.stackParentMerged && !session.merged[path]?.[ref.short]
          ? [
              {
                label: `Restack ${ref.short} (${ref.stackParent} was merged)`,
                icon: 'rebase',
                run: async () => {
                  const before = ref.commit
                  const done = await session.run(() => Restack(ctx.path, ref.short).then(() => true))
                  // What became of its commits (#1040).
                  if (done && ctx.compareVersions) toasts.show(`Restacked ${ref.short}.`, { label: 'What changed?', run: () => ctx.compareVersions?.(ref.short, before, 'Before the restack') })
                },
              },
            ]
          : [],
        [...focusItems(ctx, ref, ref.short), hideItem(ctx, ref, ref.short)],
        [markItem(ctx, ref, ref.short), stackItem(ctx, ref)],
        [
          {
            label: ref.worktree ? `Delete ${ref.short} and its worktree…` : `Delete ${ref.short}…`,
            icon: 'trash',
            disabled: ref.head,
            run: async () => {
              // Not knowing just means asking, as if the branch weren't merged.
              const merge = await BranchMergeState(path, ref.short).catch(() => null)
              // Asked again, since the worktree may have changed since the refs were read.
              const tree = ref.worktree ? ((await Worktrees(path).catch(() => [])) ?? []).find((w) => w.branch === ref.short) : undefined
              openDialog(tree ? deleteWorktreeBranchDialog(path, ref, tree, merge) : deleteBranchDialog(path, ref, merge))
            },
          },
        ],
      )
    case 'remote':
      {
        const [first, ...tail] = ref.short.split('/')
        const remote = extras?.remote ?? first
        const rest = (extras?.branch ?? tail.join('/')).split('/')
        const name = rest.join('/')
        const hint = remoteBranchHint(ref.short, extras)
        return groups(
          hint ? [{ label: ref.short, hint, heading: true, disabled: true }] : [],
          linkItems(path, name),
          webItems(ref.short, extras),
          [
            // Git makes a local branch tracking it, or switches to the one of that name.
            extras?.localExists
              ? { label: `Checkout ${name}`, icon: 'branch', hint: 'Your local branch of the same name', run: () => session.run(() => branch(path, 'checkout', ref.short)) }
              : {
                  label: extras ? 'Check out as a local branch' : `Checkout ${ref.short}`,
                  icon: 'branch',
                  hint: extras ? `Makes ${name}, tracking ${ref.short}` : undefined,
                  run: () => session.run(() => branch(path, 'checkout', ref.short)),
                },
            ...integrateItems(ctx, ref.short, ref.short),
          ],
          [
            { label: `Fetch just ${name}`, icon: 'fetch', hint: `From ${remote}, and nothing else`, run: () => session.run(() => FetchBranch(path, remote, name)) },
            ...focusItems(ctx, ref, name),
            hideItem(ctx, ref, name),
          ],
          [markItem(ctx, ref, name)],
          [
            {
              label: `Delete ${ref.short} from ${remote}`,
              icon: 'trash',
              danger: true,
              run: (() => {
                const del = push(path, remote, 'delete-branch', rest.join('/'))
                // Trunk and Environment branches ask first, naming the kind; others go at once.
                const warning = kindWarning(rest.join('/'), ref.branchKind, CONFIRM_DELETE)
                if (!warning) return del
                return () =>
                  openDialog({
                    title: `Delete ${rest.join('/')} from ${remote}?`,
                    message: `${warning} Deleting it removes it from ${remote} for everyone.`,
                    submit: 'Delete from ' + remote,
                    danger: true,
                    run: () => attempt(async () => del()),
                  })
              })(),
            },
          ],
        )
      }
    case 'tag':
      return groups(
        [...integrateItems(ctx, ref.name, ref.short), { label: `Push tag ${ref.short} to origin`, icon: 'push', run: push(path, 'origin', 'tag', ref.short) }],
        archiveItems(ref.name, ref.short, `Save ${ref.short} as an archive…`, ctx),
        [
          { label: `Delete tag ${ref.short}`, icon: 'trash', danger: true, run: () => session.run(() => branch(path, 'untag', ref.short)) },
          { label: `Delete tag ${ref.short} from origin`, icon: 'trash', danger: true, run: push(path, 'origin', 'delete-tag', ref.short) },
        ],
      )
    case 'stash': {
      const act = (action: string) => () => session.run(() => StashAction(path, ref.commit, action))
      return groups(
        [
          { label: 'Apply stash', icon: 'stash', run: act('apply') },
          { label: 'Pop stash', icon: 'pull', run: act('pop') },
        ],
        [{ label: 'Drop stash', icon: 'trash', danger: true, run: act('drop') }],
      )
    }
  }
}

/** Menu items for a commit row, before the items for refs pointing at it. fold is what the
 * backend says about folding the staged changes into it, when anything is staged. */
export function commitItems(row: Row, refs: Ref[], ctx: MenuContext, fold?: app.FoldTarget | null, skip?: git.SkipPlace | null): MenuItem[] {
  const { path, openDialog } = ctx
  if (refs.some((r) => r.kind === 'stash')) return []
  const short = row.id.slice(0, 7)
  return [
    {
      label: 'Create branch here…',
      icon: 'branch',
      run: () => openDialog(branchAtDialog(path, row.id)),
    },
    {
      label: 'Create tag here…',
      icon: 'tag',
      run: () =>
        openDialog({
          title: `New tag at ${short}`,
          fields: [
            { key: 'name', label: 'Tag name', placeholder: 'v1.0.0' },
            { key: 'message', label: 'Message (makes an annotated tag)', type: 'textarea' },
          ],
          submit: 'Create tag',
          run: (v) => attempt(() => branch(path, 'tag', String(v.name).trim(), row.id, String(v.message))),
        }),
    },
    {
      label: `Checkout ${short} (detached)`,
      icon: 'commit',
      separator: true,
      run: () => session.run(() => branch(path, 'checkout', row.id)),
    },
    ...(ctx.current() && !refs.some((r) => r.head)
      ? [{ label: `Cherry-pick ${short} onto ${ctx.current()}`, icon: 'cherry-pick' as const, run: integrate(path, 'cherry-pick', row.id) }]
      : []),
    ...(ctx.current() && !refs.some((r) => r.head)
      ? [{ label: `Interactive rebase ${ctx.current()} from here…`, icon: 'rebase' as const, run: () => ctx.openRebase(row.id) }]
      : []),
    ...foldItems(row, ctx, fold),
    ...(ctx.openBisect ? [{ label: 'Find what broke it, up to here…', icon: 'search' as const, run: () => ctx.openBisect?.(row.id) }] : []),
    ...skipItems(row, ctx, skip),
    ...patchItems(row, ctx),
    ...archiveItems(row.id, short, 'Save as an archive…', ctx),
    {
      label: `Reset ${ctx.current() || 'HEAD'} to ${short}…`,
      icon: 'reset',
      separator: true,
      run: () =>
        openDialog({
          title: `Reset ${ctx.current() || 'HEAD'} to ${short}`,
          message:
            'Soft keeps your changes staged. Mixed keeps them as unstaged changes. Hard discards uncommitted changes to tracked files and cannot be undone from the working tree.',
          fields: [
            {
              key: 'mode',
              label: 'Mode',
              type: 'select',
              value: 'mixed',
              options: [
                { value: 'soft', label: 'Soft: keep changes staged' },
                { value: 'mixed', label: 'Mixed: keep changes unstaged' },
                { value: 'hard', label: 'Hard: discard all changes' },
              ],
            },
          ],
          submit: 'Reset',
          danger: true,
          run: (v) => attempt(() => Integrate(path, 'reset', [row.id, String(v.mode)])),
        }),
    },
    row.parents > 1
      ? {
          label: `Revert merge ${short}…`,
          icon: 'revert',
          run: () =>
            openDialog({
              title: `Revert merge ${short}`,
              message: 'Choose the parent whose side to keep. Parent 1 is usually the branch that was merged into.',
              fields: [
                {
                  key: 'mainline',
                  label: 'Keep',
                  type: 'select',
                  value: '1',
                  options: Array.from({ length: row.parents }, (_, i) => ({ value: String(i + 1), label: `Parent ${i + 1}` })),
                },
              ],
              submit: 'Revert',
              run: (v) => attempt(() => Integrate(path, 'revert', [row.id, String(v.mainline)])),
            }),
        }
      : { label: `Revert ${short}`, icon: 'revert', run: integrate(path, 'revert', row.id, '') },
    // Who wrote it: the same card a click on the author opens, for rows that don't name them.
    ...(ctx.openAuthor && row.author ? [{ label: `About ${row.author}`, icon: 'people' as const, separator: true, run: () => ctx.openAuthor?.(row) }] : []),
  ]
}

const REF_ICONS = { local: 'branch', remote: 'remote', tag: 'tag', stash: 'stash' } as const

/**
 * A commit's whole menu: its own items, then one row per ref that opens a submenu with that ref's
 * items, since a commit can carry several refs and a flat list runs to 30 items. A stash has no
 * commit items, so its own go straight in the menu.
 */
export function commitMenuItems(row: Row, refs: Ref[], ctx: MenuContext, extras?: Map<string, RefExtras>, fold?: app.FoldTarget | null, skip?: git.SkipPlace | null): MenuItem[] {
  const own = commitItems(row, refs, ctx, fold, skip)
  if (own.length === 0) return groups(...refs.map((r) => refItems(r, ctx, extras?.get(r.short))))
  return groups(
    own,
    refs.map((r) => ({ label: r.short, icon: REF_ICONS[r.kind], items: refItems(r, ctx, extras?.get(r.short)) })),
  )
}

/**
 * Items for dropping one graph row onto another. One side must be the checked-out branch:
 * dropping something onto it brings that thing in; dragging it onto something moves it.
 */
export function dropItems(source: Row, sourceRefs: Ref[], target: Row, targetRefs: Ref[], ctx: MenuContext): MenuItem[] {
  const cur = ctx.current()
  if (!cur || source.id === target.id) return []
  const named = (refs: Ref[]) => refs.filter((r) => r.kind !== 'stash' && !r.head)
  const describe = (row: Row, refs: Ref[]) => {
    const r = named(refs)[0]
    return r ? { target: r.kind === 'tag' ? r.name : r.short, label: r.short } : { target: row.id, label: row.id.slice(0, 7) }
  }
  if (targetRefs.some((r) => r.head)) {
    const s = describe(source, sourceRefs)
    return [
      ...integrateItems(ctx, s.target, s.label),
      ...(named(sourceRefs).length === 0
        ? [{ label: `Cherry-pick ${s.label} onto ${cur}`, icon: 'cherry-pick' as const, run: integrate(ctx.path, 'cherry-pick', source.id) }]
        : []),
    ]
  }
  if (sourceRefs.some((r) => r.head)) {
    const t = describe(target, targetRefs)
    return integrateItems(ctx, t.target, t.label)
  }
  return []
}

/** The dialog for a new branch at a commit (from the graph, or a reflog entry). */
export function branchAtDialog(path: string, commit: string): DialogSpec {
  return {
    title: `New branch at ${commit.slice(0, 7)}`,
    fields: [
      { key: 'name', label: 'Branch name', placeholder: 'feature/my-change' },
      { key: 'checkout', label: 'Check it out', type: 'checkbox', value: true },
    ],
    submit: 'Create branch',
    warn: caseWarning(path),
    run: (v) => attempt(() => branch(path, 'create', String(v.name).trim(), commit, v.checkout ? 'true' : '')),
  }
}

/** What a stack's row offers. members is its branches, the top first, so the last is the
 * bottom. A stack that forks has more than one top. */
export function stackItems(members: Ref[], ctx: MenuContext): MenuItem[] {
  const { path } = ctx
  const bottom = members[members.length - 1].short
  const names = members.map((r) => r.short)
  const tops = members.filter((r) => !members.some((o) => o.stackParent === r.short))
  const one = tops.length === 1
  return groups(
    tops.map((t) => ({
      label: one ? `Check out top of stack (${t.short})` : `Check out ${t.short}`,
      icon: 'branch',
      disabled: t.head,
      run: () => checkoutRef(path, t),
    })),
    tops.map((t) => ({
      label: one ? 'New branch on top…' : `New branch on ${t.short}…`,
      icon: 'plus',
      run: () => ctx.openDialog(branchOnDialog(path, t.short)),
    })),
    [
      { label: 'Update stack', icon: 'rebase', run: () => (one ? updateStack(path, bottom, names) : tellForks()) },
      { label: 'Rebase stack onto…', icon: 'rebase', run: () => (one ? rebaseStackDialog(ctx, names) : tellForks()) },
      { label: 'Push stack', icon: 'push', danger: true, run: () => pushStack(ctx, members) },
    ],
    [
      members.every((r) => r.focused)
        ? { label: 'Stop focusing', icon: 'focus', run: () => session.run(() => SetGraphFocus(path, '', false)) }
        : { label: 'Focus on this stack', icon: 'focus', run: () => session.run(() => SetGraphFocus(path, bottom, true)) },
    ],
    [{ label: 'Unstack', icon: 'stack', run: () => unstack(path, bottom, names) }],
    [{ label: 'Delete stack…', icon: 'trash', run: () => deleteStack(ctx, bottom, names) }],
  )
}

/** --update-refs moves one line of commits, and rebasing each fork would duplicate what they share. */
function tellForks() {
  toasts.show('This stack forks, so it can’t move as one. Restack each branch on its own.')
}

async function updateStack(path: string, bottom: string, names: string[]) {
  toasts.show('Updating the stack…')
  const merged = await session.run(() => UpdateStack(path, names))
  if (!merged) return
  if (merged.length === 0) {
    toasts.show('The stack is up to date with Trunk.')
    return
  }
  const left = merged.length === names.length ? 'Everything in this stack is merged' : `Updated. ${merged.join(', ')} ${merged.length === 1 ? 'is' : 'are'} merged`
  toasts.show(`${left}, and can be deleted.`, {
    label: 'Delete',
    run: async () => {
      await session.run(() => DeleteStack(path, bottom, merged, false))
    },
  })
}

async function rebaseStackDialog(ctx: MenuContext, names: string[]) {
  const refs = ((await session.run(() => Refs(ctx.path))) as Ref[] | undefined) ?? []
  const others = refs.filter((r) => r.kind === 'local' && !names.includes(r.short))
  const trunk = others.find((r) => r.branchKind === 'trunk') ?? others[0]
  ctx.openDialog({
    title: 'Rebase stack onto',
    message: `Moves all ${names.length} branches, keeping each in place, and checks out ${names[0]}. Conflicts stop it for you to fix, branch by branch.`,
    fields: [{ key: 'onto', label: 'Branch', type: 'select', value: trunk?.short ?? '', options: others.map((r) => ({ value: r.short, label: r.short })) }],
    submit: 'Rebase stack',
    run: (v) => attempt(() => RebaseStack(ctx.path, names, String(v.onto))),
  })
}

/** Force pushing is routine after a rebase, so it only asks when something would really be lost
 * or a branch is one that asks anyway. */
async function pushStack(ctx: MenuContext, members: Ref[]) {
  const { path } = ctx
  const got = await session.run(() => StackPushPlan(path, members.map((r) => r.short)))
  if (!got) return
  const plan = { ...got, push: got.push ?? [], losses: (got.losses ?? []).map((l) => ({ ...l, commits: l.commits ?? [] })) }
  if (plan.push.length === 0) {
    toasts.show('Everything in this stack is merged, so there’s nothing to push.')
    return
  }
  const send = async () => {
    await PushStack(path, plan.push)
    toasts.show(`Pushed ${plan.push.length === 1 ? '1 branch' : `${plan.push.length} branches`}.`)
  }
  const kinds = members.filter((r) => plan.push.includes(r.short)).map((r) => kindWarning(r.short, r.branchKind, CONFIRM_FORCE_PUSH)).filter(Boolean)
  if (plan.losses.length === 0 && kinds.length === 0) {
    await session.run(send)
    return
  }
  const lost = plan.losses.map((l) => `${l.upstream} would lose:\n${l.commits.map((c) => `${c.short} ${c.subject} (${c.author})`).join('\n')}${l.total > l.commits.length ? `\nand ${l.total - l.commits.length} more` : ''}`)
  ctx.openDialog({
    title: `Force push ${plan.push.length === 1 ? '1 branch' : `${plan.push.length} branches`}?`,
    message: [...kinds, ...lost, 'This replaces their history on the remote for everyone, as long as nobody has pushed since you last fetched.'].join('\n\n'),
    submit: 'Force push anyway',
    danger: true,
    run: () => attempt(send),
  })
}

function branchOnDialog(path: string, start: string): DialogSpec {
  return {
    title: `New branch on ${start}`,
    fields: [
      { key: 'name', label: 'Branch name', placeholder: 'feature/my-change' },
      { key: 'checkout', label: 'Check it out', type: 'checkbox', value: true },
    ],
    submit: 'Create branch',
    warn: caseWarning(path),
    run: (v) => attempt(() => branch(path, 'create', String(v.name).trim(), start, v.checkout ? 'true' : '')),
  }
}

/** The bottom branch was never stacked on anything, so there's nothing to change on it. */
async function unstack(path: string, bottom: string, names: string[]) {
  const stacked = names.filter((n) => n !== bottom)
  const before = await session.run(() => Unstack(path, stacked))
  if (!before) return
  toasts.show(`Unstacked ${bottom}. Its branches show separately now.`, {
    label: 'Undo',
    run: async () => {
      await session.run(() => RestoreStack(path, stacked, before))
    },
  })
}

/** Everything merged goes straight away, with Undo in the message that leaves. Anything that
 * isn't gets a dialog naming it. */
async function deleteStack(ctx: MenuContext, bottom: string, names: string[]) {
  const { path } = ctx
  const got = await session.run(() => StackDeletePlan(path, names))
  if (!got) return
  const plan = { ...got, keep: got.keep ?? [], delete: got.delete ?? [], unmerged: got.unmerged ?? [] }
  const kept = plan.keep.length
    ? `${plan.keep.join(', ')} ${plan.keep.length === 1 ? 'stays because it is' : 'stay because they are'} checked out, in a worktree, hidden, protected, or built on by another branch.`
    : ''
  if (plan.delete.length === 0) {
    toasts.show(`Nothing in this stack can be deleted: ${kept}`)
    return
  }
  if (plan.unmerged.length === 0) {
    await session.run(() => DeleteStack(path, bottom, plan.delete, false))
    if (kept) toasts.show(kept)
    return
  }
  const lost = plan.unmerged.map((u) => (u.commits ? `${u.name}: ${u.commits === 1 ? '1 commit' : `${u.commits} commits`} not merged` : `${u.name}: not merged`))
  ctx.openDialog({
    title: `Delete stack ${bottom}?`,
    message: [`Some of this work isn't merged anywhere:`, lost.join('\n'), kept, 'You can bring it all back with Undo.'].filter(Boolean).join('\n\n'),
    submit: `Delete ${plan.delete.length === 1 ? '1 branch' : `${plan.delete.length} branches`}`,
    danger: true,
    run: () => attempt(() => DeleteStack(path, bottom, plan.delete, true)),
  })
}

/** The dialog for "new branch from HEAD". */
export function newBranchDialog(ctx: MenuContext): DialogSpec {
  return {
    title: 'New branch',
    message: 'Starts at the current commit (HEAD).',
    fields: [
      { key: 'name', label: 'Branch name', placeholder: 'feature/my-change' },
      { key: 'checkout', label: 'Check it out', type: 'checkbox', value: true },
    ],
    submit: 'Create branch',
    warn: caseWarning(ctx.path),
    run: (v) => attempt(() => branch(ctx.path, 'create', String(v.name).trim(), '', v.checkout ? 'true' : '')),
  }
}

/** Double-click on a ref in the sidebar checks it out. */
export function checkoutRef(path: string, ref: Ref) {
  if (ref.kind === 'stash' || ref.head) return
  // Git won't check out a branch that's in another worktree, so this goes there instead.
  if (ref.worktree) return void session.open(ref.worktree)
  void session.run(() => branch(path, 'checkout', ref.kind === 'tag' ? ref.name : ref.short))
}
