import { describe, expect, it, vi } from 'vitest'
import type { Ref, Row } from './graph/rowCache'
import type * as app from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/models.js'
import type * as git from '../../bindings/github.com/git-revenge/gitrevenge/internal/git/models.js'
import { BranchCaseTwin, Pull, PullBranch, PushBranch } from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
import { session } from './session.svelte'
import { stackItems, commitItems, commitMenuItems, foldItems, deleteBranchDialog, deleteWorktreeBranchDialog, dropItems, groups, newBranchDialog, refItems, skipItems, upstreamDialog, type MenuContext } from './menus'

vi.mock('../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js', async (original) => ({
  ...(await original<typeof import('../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js')>()),
  BranchCaseTwin: vi.fn(async () => ''),
  Pull: vi.fn(async () => {}),
  PullBranch: vi.fn(async () => {}),
  PushBranch: vi.fn(async () => {}),
}))

// Its messages listen for events from the app, which isn't here.
vi.mock('./toasts.svelte', () => ({ toasts: { show: vi.fn() } }))

const row = (id: string): Row => ({ index: 0, col: 0, color: 0, up: [], down: [], width: 1, id, parents: 1, author: '', authorTime: 0, subject: '' })
const ref = (short: string, kind: Ref['kind'], head = false): Ref => ({
  name: kind === 'tag' ? `refs/tags/${short}` : short,
  short,
  kind,
  head,
  commit: '',
  upstream: '',
  ahead: 0,
  behind: 0,
  gone: false,
})
const ctx = (current: string): MenuContext => ({ path: '/r', current: () => current, openDialog: () => {}, openRebase: () => {}, openPreview: () => {}, openReflog: () => {} })
const labels = (items: { label: string }[]) => items.map((i) => i.label)

describe('dropItems', () => {
  const head = [ref('main', 'local', true)]

  it('dropping a branch onto the checked-out branch merges or rebases', () => {
    const items = dropItems(row('a'.repeat(40)), [ref('feature', 'local')], row('b'.repeat(40)), head, ctx('main'))
    expect(labels(items)).toEqual(['Merge feature into main…', 'Rebase main onto feature…'])
  })

  it('dropping a bare commit onto the checked-out branch also offers cherry-pick', () => {
    const items = dropItems(row('c'.repeat(40)), [], row('b'.repeat(40)), head, ctx('main'))
    expect(labels(items)).toContain('Cherry-pick ccccccc onto main')
  })

  it('dragging the checked-out branch onto a tag offers rebasing onto it', () => {
    const items = dropItems(row('b'.repeat(40)), head, row('d'.repeat(40)), [ref('v1.0', 'tag')], ctx('main'))
    expect(labels(items)).toContain('Rebase main onto v1.0…')
  })

  it('offers nothing when neither side is checked out, or HEAD is detached', () => {
    expect(dropItems(row('a'.repeat(40)), [ref('x', 'local')], row('b'.repeat(40)), [ref('y', 'local')], ctx('main'))).toEqual([])
    expect(dropItems(row('a'.repeat(40)), [ref('x', 'local')], row('b'.repeat(40)), head, ctx(''))).toEqual([])
  })
})

describe('groups', () => {
  const item = (label: string) => ({ label, run: () => {} })

  it('starts each non-empty group after the first with a separator', () => {
    const items = groups([item('a'), item('b')], [], [item('c')])
    expect(items.map((i) => [i.label, !!i.separator])).toEqual([
      ['a', false],
      ['b', false],
      ['c', true],
    ])
  })

  it('drops a repeated label, keeping the first', () => {
    const first = item('same')
    const items = groups([first, item('a')], [item('same'), item('b')])
    expect(labels(items)).toEqual(['same', 'a', 'b'])
    expect(items[0]).toBe(first)
  })

  it('keeps the group rule when a group loses its first item', () => {
    const items = groups([item('same')], [item('same'), item('b')])
    expect(items.map((i) => [i.label, !!i.separator])).toEqual([
      ['same', false],
      ['b', true],
    ])
  })

  it('keeps a rule from an item that was dropped', () => {
    const items = groups([item('same'), item('a')], [item('b'), { ...item('same'), separator: true }, item('c')])
    expect(items.map((i) => [i.label, !!i.separator])).toEqual([
      ['same', false],
      ['a', false],
      ['b', true],
      ['c', true],
    ])
  })
})

// The graph's menu for a commit combines the items of every ref on it (#323).
describe('a commit menu with several refs', () => {
  const menu = (refs: Ref[], current = 'main') => labels(groups(commitItems(row('a'.repeat(40)), refs, ctx(current)), ...refs.map((r) => refItems(r, ctx(current)))))
  const expectUnique = (list: string[]) => expect(list.filter((l, i) => list.indexOf(l) !== i)).toEqual([])

  it('has no repeated labels for a branch and its remote', () => {
    expectUnique(menu([ref('main', 'local', true), ref('origin/main', 'remote')]))
  })

  it('has no repeated labels for branches with different names', () => {
    expectUnique(menu([ref('feature/x', 'local', true), ref('origin/y', 'remote')], 'feature/x'))
    expectUnique(menu([ref('one', 'local'), ref('two', 'local'), ref('v1', 'tag')]))
  })

  it('names the branch on the items a second branch would repeat', () => {
    const list = menu([ref('one', 'local'), ref('two', 'local')])
    for (const label of ['Mark one as…', 'Mark two as…', 'Stack one on…', 'Stack two on…']) expect(list).toContain(label)
  })

  it('offers one Mark and one Hide when a branch and its remote share a name', () => {
    const list = menu([ref('main', 'local'), ref('origin/main', 'remote')])
    expect(list.filter((l) => l === 'Mark main as…')).toHaveLength(1)
    expect(list.filter((l) => l === 'Hide main')).toHaveLength(1)
  })
})

describe('refItems', () => {
  it('keeps checkout and delete on the checked-out branch, disabled', () => {
    const items = refItems(ref('main', 'local', true), ctx('main'))
    expect(items.filter((i) => i.disabled).map((i) => i.label)).toEqual(['Checkout main', 'Delete main…'])
  })
})

// #506
describe('focusing the graph', () => {
  const ctx = { path: '/r', current: () => 'main', openDialog: () => {}, openRebase: () => {}, openPreview: () => {}, openReflog: () => {} } as unknown as MenuContext
  const labels = (items: { label: string }[]) => items.map((i) => i.label)

  it('offers a branch, and its stack when it has one', () => {
    expect(labels(refItems(ref('topic', 'local'), ctx))).toContain('Focus on topic')
    expect(labels(refItems(ref('topic', 'local'), ctx))).not.toContain('Focus on the stack of topic')
    const stacked = labels(refItems({ ...ref('topic', 'local'), stackParent: 'low', stackDepth: 2, stackSize: 2 }, ctx))
    expect(stacked).toContain('Focus on topic')
    expect(stacked).toContain('Focus on the stack of topic')
  })

  it('names a remote branch without its remote, as hiding does', () => {
    expect(labels(refItems(ref('origin/topic', 'remote'), ctx))).toContain('Focus on topic')
  })

  it('only offers to stop on what is focused', () => {
    const items = labels(refItems({ ...ref('topic', 'local'), focused: true, stackSize: 2 }, ctx))
    expect(items).toContain('Stop focusing')
    expect(items.filter((l) => l.startsWith('Focus on'))).toEqual([])
  })

  it('is on the menu of a stack', () => {
    const members = [
      { ...ref('top', 'local'), stackParent: 'low', stackDepth: 2, stackSize: 2 },
      { ...ref('low', 'local'), stackDepth: 1, stackSize: 2 },
    ]
    expect(labels(stackItems(members, ctx))).toContain('Focus on this stack')
    expect(labels(stackItems(members.map((m) => ({ ...m, focused: true })), ctx))).toContain('Stop focusing')
  })
})

// #505
describe('a branch in another worktree', () => {
  const topic = { ...ref('topic', 'local'), worktree: '/wt/topic' }
  const ctx = { path: '/r', current: () => 'main', openDialog: () => {}, openRebase: () => {}, openPreview: () => {}, openReflog: () => {} } as unknown as MenuContext
  const keys = (d: ReturnType<typeof deleteWorktreeBranchDialog>) => (d.fields ?? []).map((f) => f.key)
  const linked = { path: '/wt/topic', main: false, prunable: false }

  it('opens the worktree instead of checking out, and offers no pull', () => {
    const labels = refItems({ ...topic, upstream: 'origin/topic' }, ctx).map((i) => i.label)
    expect(labels).toContain('Open the worktree of topic')
    expect(labels).not.toContain('Checkout topic')
    expect(labels).not.toContain('Pull topic')
    expect(labels).toContain('Delete topic and its worktree…')
  })

  it('leaves a branch that is not in a worktree alone', () => {
    const labels = refItems(ref('topic', 'local'), ctx).map((i) => i.label)
    expect(labels).toContain('Checkout topic')
    expect(labels).toContain('Delete topic…')
  })

  it('says which folder goes, and asks about changes and unmerged commits', () => {
    const d = deleteWorktreeBranchDialog('/r', topic, linked, { target: 'main', how: '', unmerged: 2 })
    expect(d.message).toContain('/wt/topic')
    expect(d.message).toContain('2 commits are not on main')
    expect(keys(d)).toEqual(['changes', 'commits'])
    expect(d.danger).toBe(true)
  })

  it('needs no tick for commits once they are merged', () => {
    const d = deleteWorktreeBranchDialog('/r', topic, linked, { target: 'main', how: 'squashed', unmerged: 0 })
    expect(keys(d)).toEqual(['changes'])
    expect(d.message).toContain('already on main')
  })

  it('has nothing to lose in a folder that is already gone', () => {
    const d = deleteWorktreeBranchDialog('/r', topic, { ...linked, prunable: true }, { target: 'main', how: 'merged', unmerged: 0 })
    expect(keys(d)).toEqual([])
    expect(d.message).toContain('already gone')
  })

  it('offers to open the main worktree, which it can not remove', () => {
    const d = deleteWorktreeBranchDialog('/r', topic, { path: '/src', main: true, prunable: false }, null)
    expect(d.submit).toBe('Open the main worktree')
    expect(d.danger).toBeFalsy()
    expect(d.fields).toBeUndefined()
  })
})

// #444: a squash-merged branch made you force the delete.
describe('deleting a branch', () => {
  const topic = ref('topic', 'local')
  const forced = (d: ReturnType<typeof deleteBranchDialog>) => (d.fields ?? []).some((f) => f.key === 'force')

  it('needs no tick when it was merged', () => {
    const d = deleteBranchDialog('/r', topic, { target: 'main', how: 'merged', unmerged: 0 })
    expect(forced(d)).toBe(false)
    expect(d.message).toContain('already merged into main')
    expect(d.danger).toBe(false)
  })

  it('needs no tick when its changes landed by a squash or rebase', () => {
    const d = deleteBranchDialog('/r', topic, { target: 'origin/main', how: 'squashed', unmerged: 0 })
    expect(forced(d)).toBe(false)
    expect(d.message).toContain('already on origin/main')
  })

  it('takes a tick and says what would be lost otherwise', () => {
    const d = deleteBranchDialog('/r', topic, { target: 'main', how: '', unmerged: 2 })
    expect(forced(d)).toBe(true)
    expect(d.message).toContain('2 commits are not on main')
    expect(d.danger).toBe(true)
    expect(deleteBranchDialog('/r', topic, { target: 'main', how: '', unmerged: 1 }).message).toContain('1 commit is not on main')
  })

  it('takes a tick when it could not tell', () => {
    for (const merge of [null, { target: '', how: '', unmerged: 0 }]) {
      const d = deleteBranchDialog('/r', topic, merge)
      expect(forced(d)).toBe(true)
      expect(d.message).toContain('removed locally')
    }
  })

  it('still warns about a kind that asks first', () => {
    const d = deleteBranchDialog('/r', { ...topic, branchKind: 'trunk' }, { target: 'main', how: 'merged', unmerged: 0 })
    expect(d.message).toMatch(/trunk/i)
    expect(d.danger).toBe(true)
  })
})

// #474
describe('a stack', () => {
  const stack = [
    { ...ref('top', 'local'), stackParent: 'mid' },
    { ...ref('mid', 'local'), stackParent: 'bottom' },
    ref('bottom', 'local'),
  ]

  it('offers the top of the stack, then Unstack and Delete', () => {
    expect(labels(stackItems(stack, ctx('main')))).toEqual(['Check out top of stack (top)', 'New branch on top…', 'Update stack', 'Rebase stack onto…', 'Push stack', 'Focus on this stack', 'Unstack', 'Delete stack…'])
  })

  it('names each top when it forks', () => {
    const forked = [{ ...ref('other', 'local'), stackParent: 'mid' }, ...stack]
    const got = labels(stackItems(forked, ctx('main')))
    expect(got).toContain('Check out other')
    expect(got).toContain('Check out top')
    expect(got).toContain('New branch on other…')
    expect(got).toContain('New branch on top…')
  })

  it('has nothing to check out when already on top', () => {
    const items = stackItems([{ ...stack[0], head: true }, stack[1], stack[2]], ctx('top'))
    expect(items.find((i) => i.label?.startsWith('Check out'))?.disabled).toBe(true)
  })
})

// #463
describe('Restack', () => {
  const stacked = { ...ref('top', 'local'), stackParentMerged: true, stackParent: 'bottom' }
  const restack = () => labels(refItems(stacked, ctx('main'))).filter((l) => l.startsWith('Restack'))

  it('is offered when the branch below merged and this one has work of its own', () => {
    session.merged['/r'] = {}
    expect(restack()).toHaveLength(1)
  })

  it('is not offered on a branch that is itself merged', () => {
    session.merged['/r'] = { top: 'main' }
    expect(restack()).toEqual([])
    session.merged['/r'] = {}
  })
})

describe('Pull on a branch', () => {
  const pull = (r: Ref) => labels(refItems(r, ctx('main'))).filter((l) => l.startsWith('Pull'))
  const tracking = { ...ref('feat', 'local'), upstream: 'origin/feat' }

  it('is offered on a branch that has an upstream and is not checked out', () => {
    expect(pull(tracking)).toEqual(['Pull feat'])
  })

  it('is offered on the checked-out branch too', () => {
    expect(pull({ ...tracking, head: true })).toEqual(['Pull feat'])
  })

  it('is not offered without an upstream', () => {
    expect(pull(ref('feat', 'local'))).toEqual([])
    expect(pull({ ...tracking, gone: true })).toEqual([])
  })

  it('goes through the toolbar\'s pull on the checked-out branch, and fast-forwards any other', async () => {
    const item = (r: Ref) => refItems(r, ctx('main')).find((i) => i.label === 'Pull feat')!
    await item({ ...tracking, head: true }).run?.()
    expect(Pull).toHaveBeenCalledWith('/r', '')
    expect(PullBranch).not.toHaveBeenCalled()
    await item(tracking).run?.()
    expect(PullBranch).toHaveBeenCalledWith('/r', 'feat')
  })
})

describe('Push on a branch', () => {
  const push = (r: Ref) => labels(refItems(r, ctx('main'))).filter((l) => l.startsWith('Push'))

  it('names the remote it goes to', () => {
    expect(push({ ...ref('feat', 'local'), upstream: 'origin/feat' })).toEqual(['Push feat to origin'])
    expect(push({ ...ref('feat', 'local'), upstream: 'fork/a/feat' })).toEqual(['Push feat to fork/a/feat'])
  })

  it('names the remote branch when it is called something else', () => {
    expect(push({ ...ref('feat', 'local'), upstream: 'origin/other' })).toEqual(['Push feat to origin/other'])
  })

  it('names no remote when there is no upstream, or the upstream is a local branch', () => {
    expect(push(ref('feat', 'local'))).toEqual(['Push feat'])
    expect(push({ ...ref('feat', 'local'), upstream: 'main' })).toEqual(['Push feat'])
  })

  it('is offered on the checked-out branch and on one in another worktree', async () => {
    expect(push({ ...ref('feat', 'local', true), upstream: 'origin/feat' })).toEqual(['Push feat to origin'])
    const inTree = { ...ref('feat', 'local'), worktree: '/wt/feat' }
    expect(push(inTree)).toEqual(['Push feat'])
    await refItems(inTree, ctx('main')).find((i) => i.label === 'Push feat')!.run?.()
    expect(PushBranch).toHaveBeenCalledWith('/r', 'feat')
  })
})

describe('upstreamDialog', () => {
  const refs = [ref('main', 'local'), ref('origin/main', 'remote'), ref('origin/x', 'remote'), ref('v1', 'tag')]

  it('offers only remote branches as suggestions, in a field that takes typed text', () => {
    const field = upstreamDialog('/r', ref('main', 'local'), refs).fields![0]
    expect(field.type).toBe('combobox')
    expect(field.suggestions).toEqual(['origin/main', 'origin/x'])
  })

  it('starts on the current upstream, and says so', () => {
    const spec = upstreamDialog('/r', { ...ref('main', 'local'), upstream: 'origin/main' }, refs)
    expect(spec.fields![0].value).toBe('origin/main')
    expect(spec.message).toContain('Currently tracking origin/main.')
  })

  it('explains how to stop tracking', () => {
    expect(upstreamDialog('/r', ref('main', 'local'), refs).message).toContain('Not tracking a remote branch. Leave this empty to stop tracking.')
  })
})

describe('commitMenuItems', () => {
  const commit = row('a'.repeat(40))
  const stash = { ...ref('stash@{0}', 'stash'), subject: 'WIP' }

  it('puts each ref in its own submenu, after the commit\'s items', () => {
    const items = commitMenuItems(commit, [ref('main', 'local'), ref('origin/main', 'remote'), ref('v1', 'tag')], ctx('main'))
    const subs = items.filter((i) => i.items)
    expect(subs.map((i) => i.label)).toEqual(['main', 'origin/main', 'v1'])
    expect(subs.map((i) => i.icon)).toEqual(['branch', 'remote', 'tag'])
    expect(subs[0].separator).toBe(true)
    expect(items.indexOf(subs[0])).toBe(commitItems(commit, [], ctx('main')).length)
    expect(labels(subs[1].items!)).toContain('Delete origin/main from origin')
  })

  it('keeps items per ref apart, so each branch has its own Mark', () => {
    const items = commitMenuItems(commit, [ref('one', 'local'), ref('two', 'local')], ctx('main'))
    expect(labels(items.find((i) => i.label === 'one')!.items!)).toContain('Mark one as…')
    expect(labels(items.find((i) => i.label === 'two')!.items!)).toContain('Mark two as…')
  })

  it('has just the commit\'s items with no refs', () => {
    expect(commitMenuItems(commit, [], ctx('main')).some((i) => i.items)).toBe(false)
  })

  it('lists a stash\'s items directly', () => {
    const items = commitMenuItems(commit, [stash], ctx('main'))
    expect(items.some((i) => i.items)).toBe(false)
    expect(labels(items)).toContain('Apply stash')
  })
})

describe('smart links in branch menus', () => {
  it('puts Open KEY first for a branch name a rule matches, local or remote', async () => {
    const { linkStore } = await import('./links/links.svelte')
    linkStore.configs['/r'] = { web: true, rules: [{ name: 'Jira', pattern: 'ABC-[0-9]+', url: 'https://acme.example/browse/{0}', in: ['branches'], shipped: false, enabled: true, scope: 'global' }] } as never
    expect(labels(refItems(ref('feature/ABC-12-retry', 'local'), ctx('main')))[0]).toBe('Open ABC-12 in Jira')
    expect(labels(refItems(ref('origin/feature/ABC-12-retry', 'remote'), ctx('main')))[0]).toBe('Open ABC-12 in Jira')
    expect(labels(refItems(ref('wip-docs', 'local'), ctx('main')))[0]).not.toMatch(/^Open /)
    delete linkStore.configs['/r']
  })
})

describe('newBranchDialog', () => {
  const warn = (name: string) => newBranchDialog(ctx('main')).warn!({ name, checkout: true })

  it('warns when the name differs from a branch only by letter case', async () => {
    vi.mocked(BranchCaseTwin).mockResolvedValueOnce('foo')
    expect(await warn('Foo')).toBe("This name differs from foo only by letter case. Windows and macOS can't keep the two apart, so git there can mix them up.")
    expect(BranchCaseTwin).toHaveBeenLastCalledWith('/r', 'Foo', '')
  })

  it('names a folder twin as a folder', async () => {
    vi.mocked(BranchCaseTwin).mockResolvedValueOnce('feature/')
    expect(await warn(' Feature/y ')).toMatch(/^A folder in this name differs from feature\/ only/)
    expect(BranchCaseTwin).toHaveBeenLastCalledWith('/r', 'Feature/y', '')
  })

  it('says nothing without a twin, or a name', async () => {
    expect(await warn('fresh')).toBe('')
    vi.mocked(BranchCaseTwin).mockClear()
    expect(await warn('  ')).toBe('')
    expect(BranchCaseTwin).not.toHaveBeenCalled()
  })
})

// #922
describe("a remote branch's menu with what it reads as it opens", () => {
  const web = {
    branch: 'https://github.com/ris/tidewater/tree/fix/harbor',
    bases: [
      { remote: 'origin', branch: 'main', compare: 'https://github.com/ris/tidewater/compare/main...fix/harbor', request: '' },
      { remote: 'upstream', branch: 'trunk', compare: 'https://github.com/tidewater/tidewater/compare/trunk...ris:fix/harbor', request: '' },
      { remote: 'gl', branch: 'main', compare: '', request: '' },
    ],
  }
  const extras = (over: object = {}) =>
    ({ remote: 'origin', branch: 'fix/harbor', web, host: 'github.com', status: { base: 'main', ahead: 3, behind: 1 }, trackedBy: ['fix/harbor'], localExists: true, ...over }) as never

  it('heads with how far it is and who tracks it, then its pages under the host', () => {
    const items = refItems(ref('origin/fix/harbor', 'remote'), ctx('main'), extras())
    expect(items[0]).toMatchObject({ label: 'origin/fix/harbor', heading: true, hint: '3 ahead, 1 behind origin/main · Tracked by fix/harbor' })
    const l = labels(items)
    expect(l.slice(1, 6)).toEqual([
      'origin/fix/harbor on github.com',
      'Open origin/fix/harbor',
      'Compare origin/fix/harbor with origin/main',
      'Compare origin/fix/harbor with upstream/trunk',
      "Copy origin/fix/harbor's web link",
    ])
    // A base the forge can't compare with by address isn't offered, and nothing starts a request.
    expect(l.join('\n')).not.toMatch(/gl\/main|pull request|merge request/i)
    expect(l).toContain('Checkout fix/harbor')
    expect(l).toContain('Fetch just fix/harbor')
    expect(l).toContain('Focus on fix/harbor')
  })

  it('offers to check it out as a new local branch when there is none', () => {
    const item = refItems(ref('origin/fix/harbor', 'remote'), ctx('main'), extras({ localExists: false, trackedBy: [] })).find((i) => i.label === 'Check out as a local branch')
    expect(item?.hint).toBe('Makes fix/harbor, tracking origin/fix/harbor')
  })

  it('leaves the pages out, not greyed, without a web address', () => {
    const items = refItems(ref('nas/fix', 'remote'), ctx('main'), extras({ remote: 'nas', branch: 'fix', web: undefined, host: '' }))
    expect(labels(items).filter((l) => l.endsWith(' on ') || / on \S+\.\S+$/.test(l) || l.startsWith('Open') || l.startsWith('Compare') || l.includes('web link'))).toEqual([])
  })

  it("gives a local branch its upstream's pages", () => {
    const local = { ...ref('fix/harbor', 'local'), upstream: 'origin/fix/harbor' }
    const l = labels(refItems(local, ctx('main'), extras()))
    expect(l).toContain('Open origin/fix/harbor')
    expect(l).toContain('Compare origin/fix/harbor with upstream/trunk')
  })

  it('carries them into the commit menu, ref by ref', () => {
    const r = ref('origin/fix/harbor', 'remote')
    const items = commitMenuItems(row('a'.repeat(40)), [r], ctx('main'), new Map([[r.short, extras()]]))
    const sub = items.find((i) => i.label === 'origin/fix/harbor')
    expect(labels(sub?.items ?? [])).toContain('Open origin/fix/harbor')
  })
})

// #927
describe('Always push … to', () => {
  it('lists every remote, checks the one it pushes to, and goes back to where the rest go', () => {
    const local = { ...ref('feature', 'local'), pushRemote: 'fork' }
    const items = refItems(local, ctx('main'), { remote: '', branch: 'feature', host: '', trackedBy: [], localExists: true, remotes: ['origin', 'fork'] } as never)
    const item = items.find((i) => i.label === 'Always push feature to')
    expect(item?.hint).toBe('fork, for this branch alone')
    expect(item?.items?.map((i) => (i.icon === 'check' ? '✓ ' : '') + i.label)).toEqual(['origin', '✓ fork', 'Where the rest go'])
  })

  it('is left out with no remotes, or without what the menu reads', () => {
    expect(labels(refItems(ref('feature', 'local'), ctx('main')))).not.toContain('Always push feature to')
  })

  it("names where Push really goes, by the plan", () => {
    const local = { ...ref('feature', 'local'), upstream: 'origin/feature' }
    const extras = (plan: object) => ({ remote: 'origin', branch: 'feature', host: '', trackedBy: [], localExists: true, remotes: ['origin', 'fork'], plan }) as never
    expect(labels(refItems(local, ctx('main'), extras({ remote: 'fork', ref: 'feature', ask: false, refusal: '' })))).toContain('Push feature to fork')
    expect(labels(refItems(local, ctx('main'), extras({ remote: 'origin', ref: 'topic', ask: false, refusal: '' })))).toContain('Push feature to origin/topic')
    expect(labels(refItems(local, ctx('main')))).toContain('Push feature to origin')
  })
})

describe('skipItems', () => {
  const id = 'c'.repeat(40)
  const file = '.git-blame-ignore-revs'
  const place = (over: Partial<git.SkipPlace> = {}): git.SkipPlace => ({ listed: false, file, why: '', ...over })
  const told = (): MenuContext => ({ ...ctx('main'), skipsChanged: () => {} })

  it('offers to skip a commit, or to stop, and says which file changes', () => {
    expect(skipItems(row(id), told(), place())).toMatchObject([{ label: 'Skip this commit in blame', hint: `Adds it to ${file}` }])
    expect(skipItems(row(id), told(), place({ listed: true, file: 'tools/skip.txt' }))).toMatchObject([{ label: 'Stop skipping this commit in blame', hint: 'Takes it out of tools/skip.txt' }])
    expect(labels(commitItems(row(id), [], told(), null, place()))).toContain('Skip this commit in blame')
  })

  it('is off, with the reason, where the list can’t be changed', () => {
    const hint = (over: Partial<git.SkipPlace>) => {
      const [item] = skipItems(row(id), told(), place(over))
      expect(item.disabled).toBe(true)
      return item.hint
    }
    expect(hint({ listed: true, file: '~/skip', why: 'outside' })).toBe('It’s listed in ~/skip, which isn’t one of this project’s files. Take it out there.')
    expect(hint({ why: 'link' })).toContain('is a link')
    expect(hint({ why: 'missing' })).toContain('isn’t in your working tree')
    expect(hint({ why: 'large' })).toContain('too big')
    expect(hint({ why: 'unreadable' })).toContain('can’t be read')
  })

  it('leaves out merges that aren’t listed, a bare repository, and an answer that didn’t come', () => {
    const merge = { ...row(id), parents: 2 }
    expect(skipItems(merge, told(), place())).toEqual([])
    expect(skipItems(merge, told(), place({ listed: true }))).toHaveLength(1)
    expect(skipItems(row(id), told(), place({ file: '', why: 'bare' }))).toEqual([])
    expect(skipItems(row(id), told(), null)).toEqual([])
    expect(skipItems(row(id), ctx('main'), place())).toEqual([])
  })
})

describe('foldItems', () => {
  const fold = (over: Partial<app.FoldTarget> = {}): app.FoldTarget => ({ on: true, head: false, why: '', foldWhy: '', ...over })
  const calls: string[][] = []
  const withFold = (current = 'main'): MenuContext => ({ ...ctx(current), openFold: (c, l) => calls.push(['fold', c, l]), commitFixup: (c) => calls.push(['fixup', c]) })
  const id = 'b'.repeat(40)

  it('offers both on the branch, and opens the preview or commits the fixup', () => {
    calls.length = 0
    const items = foldItems(row(id), withFold(), fold())
    expect(labels(items)).toEqual(['Fold the staged changes into this commit…', 'Commit the staged changes as a fixup for it'])
    expect(items.every((i) => !i.disabled)).toBe(true)
    items[0].run?.()
    items[1].run?.()
    expect(calls).toEqual([
      ['fold', id, 'bbbbbbb'],
      ['fixup', id],
    ])
    // It comes after the rebase item in the whole menu, with a rule before it.
    const menu = labels(commitItems(row(id), [], withFold(), fold()))
    expect(menu.indexOf('Fold the staged changes into this commit…')).toBe(menu.indexOf('Interactive rebase main from here…') + 1)
  })

  it('says folding into the newest commit amends it', () => {
    expect(foldItems(row(id), withFold(), fold({ head: true }))[0].hint).toBe('Amends it, keeping its message')
  })

  it('is off with the reason where it can’t be done, and the fixup only for what stops any commit', () => {
    const [into, fixup] = foldItems(row(id), withFold(), fold({ foldWhy: 'There’s a merge after it, which rebasing the commits after it would flatten.' }))
    expect(into).toMatchObject({ disabled: true, hint: 'There’s a merge after it, which rebasing the commits after it would flatten.' })
    expect(fixup.disabled).toBeFalsy()
    const off = foldItems(row(id), withFold(), fold({ why: 'Finish the rebase in progress first.' }))
    expect(off.map((i) => [i.disabled, i.hint])).toEqual([
      [true, 'Finish the rebase in progress first.'],
      [true, 'Finish the rebase in progress first.'],
    ])
  })

  it('isn’t offered off the branch, for a merge, without what it needs, or with nothing staged', () => {
    expect(foldItems(row(id), withFold(), fold({ on: false }))).toEqual([])
    expect(foldItems({ ...row(id), parents: 2 }, withFold(), fold())).toEqual([])
    expect(foldItems(row(id), ctx('main'), fold())).toEqual([])
    expect(foldItems(row(id), withFold(), null)).toEqual([])
    expect(labels(commitItems(row(id), [], withFold()))).not.toContain('Fold the staged changes into this commit…')
  })
})
