import { beforeEach, describe, expect, it, vi } from 'vitest'

// The backend isn't here: the bindings answer from `api`, and `fire` sends its events.
const { api, listeners } = vi.hoisted(() => ({
  api: {
    ChooseAndOpenRepo: vi.fn(),
    CloseRepo: vi.fn(),
    OpenRepo: vi.fn(),
    RecentRepos: vi.fn(),
    Refs: vi.fn(),
    RemoveRecentRepo: vi.fn(),
    RepoInfo: vi.fn(),
    RestoreSession: vi.fn(),
    SetActiveRepo: vi.fn(),
    Init: vi.fn(),
    RepoRelative: vi.fn(),
    ResolveCommit: vi.fn(),
    TakeCommandLine: vi.fn(),
    TakeProblem: vi.fn(),
    TakeTrustQuestion: vi.fn(),
    TrustRepo: vi.fn(),
    WorkingTree: vi.fn(),
  },
  listeners: new Map<string, ((data: unknown) => void)[]>(),
}))

vi.mock('../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js', () => api)
vi.mock('./native', () => ({
  listen: (name: string, listen: (data: unknown) => void) => {
    listeners.set(name, [...(listeners.get(name) ?? []), listen])
    return () => {}
  },
}))

const opens = (...paths: string[]) => paths.map((path) => ({ kind: 'open', path }))
const fire = (name: string, data: unknown) => listeners.get(name)?.forEach((listen) => listen(data))
const tab = (path: string, head = 'main') => ({ path, name: path.slice(1), head })
/** Lets everything that's ready to run, run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

let session: (typeof import('./session.svelte'))['session']

beforeEach(async () => {
  // The session is one object for the whole app, so each test loads the module afresh.
  vi.resetModules()
  listeners.clear()
  for (const fn of Object.values(api)) fn.mockReset().mockResolvedValue(undefined)
  api.RecentRepos.mockResolvedValue([])
  api.TakeProblem.mockResolvedValue(null)
  api.TakeCommandLine.mockResolvedValue([])
  api.RestoreSession.mockResolvedValue({ tabs: [tab('/a'), tab('/b'), tab('/c')], active: '/c', failed: [], configTab: '', configTabId: 'tab:config', insightsTab: '', insightsTabId: 'tab:insights', ignoreTab: '', ignoreTabId: 'tab:ignore' })
  ;({ session } = await import('./session.svelte'))
  await session.restore()
})

describe('a change that moves a branch', () => {
  it('reads the tab’s label again', async () => {
    api.RepoInfo.mockResolvedValue(tab('/b', 'feature'))
    fire('repo:changed', { path: '/b', kinds: ['head'] })
    await settle()
    expect(session.tabs.map((t) => t.head)).toEqual(['main', 'feature', 'main'])
  })

  it('leaves the label alone for a change that can’t have moved one', async () => {
    fire('repo:changed', { path: '/b', kinds: ['worktree', 'index'] })
    await settle()
    expect(api.RepoInfo).not.toHaveBeenCalled()
  })

  // The answer used to go to the place the tab had when it was asked for. A tab closed in the
  // meantime moves the ones after it, so the answer landed on a neighbour, or past the end.
  it('puts the label on its own tab when another closes while it’s being read', async () => {
    const reading = Promise.withResolvers<ReturnType<typeof tab>>()
    api.RepoInfo.mockReturnValue(reading.promise)
    fire('repo:changed', { path: '/c', kinds: ['refs'] })
    await settle()
    await session.close('/a')
    reading.resolve(tab('/c', 'feature'))
    await settle()
    expect(session.tabs).toEqual([tab('/b'), tab('/c', 'feature')])
  })

  it('drops the label of a tab that closed while it was being read', async () => {
    const reading = Promise.withResolvers<ReturnType<typeof tab>>()
    api.RepoInfo.mockImplementation((path: string) => (path === '/c' ? reading.promise : Promise.resolve(tab(path))))
    fire('repo:changed', { path: '/c', kinds: ['refs'] })
    await settle()
    await session.close('/c')
    reading.resolve(tab('/c', 'feature'))
    await settle()
    expect(session.tabs).toEqual([tab('/a'), tab('/b')])
  })
})

// gitrevenge . and gitrevenge <path>, at start and from a second command (#1327).
describe('paths named on the command line', () => {
  const restoreAfresh = async () => {
    vi.resetModules()
    listeners.clear()
    ;({ session } = await import('./session.svelte'))
    await session.restore()
  }

  it('open after last session’s tabs, the last one shown', async () => {
    api.TakeCommandLine.mockResolvedValueOnce(opens('/x', '/y'))
    api.OpenRepo.mockImplementation((path: string) => Promise.resolve(tab(path)))
    await restoreAfresh()
    expect(api.OpenRepo.mock.calls).toEqual([['/x'], ['/y']])
    expect(session.tabs.map((t) => t.path)).toEqual(['/a', '/b', '/c', '/x', '/y'])
    expect(session.active).toBe('/y')
  })

  it('open when another gitrevenge hands them on', async () => {
    api.TakeCommandLine.mockResolvedValueOnce(opens('/d'))
    api.OpenRepo.mockImplementation((path: string) => Promise.resolve(tab(path)))
    fire('cmdline:open', null)
    await settle()
    expect(session.tabs.map((t) => t.path)).toEqual(['/a', '/b', '/c', '/d'])
    expect(session.active).toBe('/d')
  })

  it('wait for last session’s tabs', async () => {
    vi.resetModules()
    listeners.clear()
    api.TakeCommandLine.mockClear()
    const restoring = Promise.withResolvers<unknown>()
    api.RestoreSession.mockReturnValueOnce(restoring.promise)
    ;({ session } = await import('./session.svelte'))
    const restored = session.restore()
    await settle()
    fire('cmdline:open', null)
    await settle()
    expect(api.TakeCommandLine).not.toHaveBeenCalled()
    restoring.resolve({ tabs: [], active: '', failed: [] })
    await restored
    expect(api.TakeCommandLine).toHaveBeenCalledTimes(1)
  })

  it('wait while the trust question is asked about one of them', async () => {
    const question = { path: '/t', name: 't', findings: [] }
    api.OpenRepo.mockImplementation((path: string) => (path === '/t' ? Promise.reject(new Error('untrusted')) : Promise.resolve(tab(path))))
    api.TakeTrustQuestion.mockResolvedValueOnce(question)
    api.TakeCommandLine.mockResolvedValueOnce(opens('/t', '/u'))
    fire('cmdline:open', null)
    await settle()
    expect(session.trustQuestion).toEqual(question)
    expect(api.OpenRepo.mock.calls).toEqual([['/t']])
    session.declineTrust()
    await settle()
    expect(api.OpenRepo.mock.calls).toEqual([['/t'], ['/u']])
    expect(session.active).toBe('/u')
  })

  it('keep the message about one that couldn’t be opened', async () => {
    api.OpenRepo.mockImplementation((path: string) => (path === '/bad' ? Promise.reject(new Error('/bad is not a git repository')) : Promise.resolve(tab(path))))
    api.TakeTrustQuestion.mockResolvedValue(null)
    api.TakeCommandLine.mockResolvedValueOnce(opens('/bad', '/ok'))
    fire('cmdline:open', null)
    await settle()
    expect(session.active).toBe('/ok')
    expect(session.error).toContain('/bad is not a git repository')
  })
})

// gitrevenge log, blame, show, apply, search, clone and init (#1329): the repository opens,
// and its view is asked to do the rest once it's on screen.
describe('commands from the command line', () => {
  let asks: (typeof import('./cmdlineAsk.svelte'))['cmdlineAsks']
  let commands: (typeof import('./commands.svelte'))['commands']
  let findAsk: (typeof import('./find/findAsk.svelte'))['findAsk']
  beforeEach(async () => {
    ;({ cmdlineAsks: asks } = await import('./cmdlineAsk.svelte'))
    ;({ commands } = await import('./commands.svelte'))
    ;({ findAsk } = await import('./find/findAsk.svelte'))
    // Opening any folder in /repo opens /repo.
    api.OpenRepo.mockImplementation((p: string) => Promise.resolve(tab(p.startsWith('/repo') ? '/repo' : p)))
    api.TakeTrustQuestion.mockResolvedValue(null)
  })
  const ask = async (...requests: object[]) => {
    api.TakeCommandLine.mockResolvedValueOnce(requests)
    fire('cmdline:open', null)
    await settle()
    await settle()
  }

  it('log opens the file’s repository and asks its view for the history', async () => {
    api.RepoRelative.mockResolvedValue('src/main.c')
    await ask({ kind: 'log', path: '/repo/src/main.c' })
    expect(api.OpenRepo).toHaveBeenCalledWith('/repo/src')
    expect(api.RepoRelative).toHaveBeenCalledWith('/repo', '/repo/src/main.c')
    expect(session.active).toBe('/repo')
    expect(asks.take('/repo')).toEqual([{ path: '/repo', kind: 'log', file: 'src/main.c' }])
  })

  it('blame carries its line', async () => {
    api.RepoRelative.mockResolvedValue('main.c')
    await ask({ kind: 'blame', path: '/repo/main.c', line: 40 })
    expect(api.OpenRepo).toHaveBeenCalledWith('/repo')
    expect(asks.take('/repo')).toEqual([{ path: '/repo', kind: 'blame', file: 'main.c', line: 40 }])
  })

  it('show selects the commit the name resolves to', async () => {
    api.ResolveCommit.mockResolvedValue('a1b2c3d4e5f6')
    await ask({ kind: 'show', path: '/repo/sub', rev: 'HEAD~2' })
    expect(api.ResolveCommit).toHaveBeenCalledWith('/repo', 'HEAD~2')
    expect(asks.take('/repo')).toEqual([{ path: '/repo', kind: 'show', commit: 'a1b2c3d4e5f6' }])
  })

  it('show of a commit that isn’t there says so, and asks nothing', async () => {
    api.ResolveCommit.mockRejectedValue(new Error("There’s no commit nope in repo."))
    await ask({ kind: 'show', path: '/repo', rev: 'nope' })
    expect(session.error).toContain('no commit nope')
    expect(asks.take('/repo')).toEqual([])
  })

  it('apply hands its files to the view', async () => {
    await ask({ kind: 'apply', path: '/repo', files: ['/tmp/1.patch', '/tmp/2.patch'] })
    expect(asks.take('/repo')).toEqual([{ path: '/repo', kind: 'apply', files: ['/tmp/1.patch', '/tmp/2.patch'] }])
  })

  it('search opens Find in files with the text', async () => {
    await ask({ kind: 'search', path: '/repo', text: 'TODO later' })
    expect(findAsk.ask).toMatchObject({ path: '/repo', text: 'TODO later' })
  })

  it('clone opens the dialog filled in', async () => {
    const seq = commands.cloneSeq
    await ask({ kind: 'clone', url: 'https://example.com/a.git', path: '/src/a' })
    expect(commands.cloneOpen).toBe(true)
    expect(commands.cloneSeq).toBe(seq + 1)
    expect(commands.cloneAt).toEqual({ url: 'https://example.com/a.git', dir: '/src/a' })
    expect(api.OpenRepo).not.toHaveBeenCalled()
  })

  it('init creates the repository and opens it', async () => {
    api.Init.mockResolvedValue('/new')
    await ask({ kind: 'init', path: '/new' })
    expect(api.Init).toHaveBeenCalledWith('/new', '')
    expect(session.active).toBe('/new')
  })

  it('init in a repository opens it, as git init leaves it', async () => {
    api.Init.mockRejectedValue(new Error('That folder is already a git repository.'))
    await ask({ kind: 'init', path: '/repo' })
    expect(session.active).toBe('/repo')
    expect(session.error).toBe('')
  })

  it('a problem with the command line shows in the banner', async () => {
    await ask({ kind: 'problem', path: '', problem: 'gitrevenge has no option --x. See gitrevenge --help.' })
    expect(session.error).toContain('no option --x')
  })

  // The repository asks the trust question: the request waits, and is done from the start
  // once the user agrees; turned down, it's dropped.
  it('waits on the trust question, then does the whole request', async () => {
    const question = { path: '/repo', name: 'repo', findings: [] }
    api.OpenRepo.mockRejectedValueOnce(new Error('untrusted'))
    api.TakeTrustQuestion.mockResolvedValueOnce(question)
    api.TrustRepo.mockResolvedValue(undefined)
    api.RepoRelative.mockResolvedValue('main.c')
    await ask({ kind: 'log', path: '/repo/main.c' })
    expect(session.trustQuestion).toEqual(question)
    expect(asks.take('/repo')).toEqual([])
    await session.trustAndOpen()
    await settle()
    expect(asks.take('/repo')).toEqual([{ path: '/repo', kind: 'log', file: 'main.c' }])

    api.OpenRepo.mockRejectedValueOnce(new Error('untrusted'))
    api.TakeTrustQuestion.mockResolvedValueOnce(question)
    await ask({ kind: 'log', path: '/repo/main.c' })
    session.declineTrust()
    await settle()
    expect(api.OpenRepo).toHaveBeenCalledTimes(3)
    expect(asks.take('/repo')).toEqual([])
  })
})

describe('folderOf', () => {
  it('is the folder a file is in', async () => {
    const { folderOf } = await import('./session.svelte')
    expect(folderOf('/repo/src/main.c')).toBe('/repo/src')
    expect(folderOf('/main.c')).toBe('/')
    expect(folderOf('C:\\src\\main.c')).toBe('C:\\src')
    expect(folderOf('C:\\main.c')).toBe('C:\\')
  })
})
