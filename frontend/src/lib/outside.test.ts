import { beforeEach, describe, expect, it, vi } from 'vitest'

// The backend's calls, as the app would make them (#1236).
const calls: unknown[][] = []
vi.mock('../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js', () => ({
  OpenInEditor: (...a: unknown[]) => Promise.resolve(void calls.push(['OpenInEditor', ...a])),
  OpenTerminal: (...a: unknown[]) => Promise.resolve(void calls.push(['OpenTerminal', ...a])),
  ShowInFileManager: (...a: unknown[]) => Promise.resolve(void calls.push(['ShowInFileManager', ...a])),
}))
vi.mock('./session.svelte', () => ({ session: { run: (fn: () => Promise<unknown>) => fn() } }))
const prefs = { editorCommand: '' }
vi.mock('./prefs.svelte', () => ({ prefs }))
const sent: unknown[][] = []
vi.mock('./commands.svelte', () => ({ commands: { openSettings: (...a: unknown[]) => void sent.push(a) } }))

const { editorItem, editorLabel, fileItems, openInEditor, openTerminal, showInFileManager, showItem, SHOW_IN } = await import('./outside')

beforeEach(() => {
  calls.length = 0
  sent.length = 0
  prefs.editorCommand = ''
})

describe('opening outside the app', () => {
  it('names the file manager as the system does', () => {
    // The tests run as Node says the system is.
    expect(['Show in Explorer', 'Show in Finder', 'Show in the file manager']).toContain(SHOW_IN)
  })

  it('sends Open in editor to Settings while no editor is named', async () => {
    expect(editorLabel(12)).toBe('Open in an editor…')
    await openInEditor('/r', 'src/a.go', 12)
    expect(calls).toEqual([])
    expect(sent).toEqual([['apps', 'editor-command', 'Name your editor, and Open in editor opens files in it.']])
  })

  it('opens the file at its line once an editor is named', async () => {
    prefs.editorCommand = 'code -g {file}:{line}'
    expect(editorLabel(12)).toBe('Open in editor at line 12')
    expect(editorLabel()).toBe('Open in editor')
    await openInEditor('/r', 'src/a.go', 12)
    await openInEditor('/r', 'src/a.go')
    expect(calls).toEqual([
      ['OpenInEditor', '/r', 'src/a.go', 12],
      ['OpenInEditor', '/r', 'src/a.go', 0],
    ])
    expect(sent).toEqual([])
  })

  it('shows a file or the repository, and opens a terminal there', async () => {
    await showInFileManager('/r', 'src/a.go')
    await showInFileManager('/r')
    await openTerminal('/r')
    expect(calls).toEqual([
      ['ShowInFileManager', '/r', 'src/a.go'],
      ['ShowInFileManager', '/r', ''],
      ['OpenTerminal', '/r'],
    ])
  })

  it('gives a file both items, and one that is gone only its folder', async () => {
    prefs.editorCommand = 'subl {file}:{line}'
    const both = fileItems('/r', 'a.go', { line: 3, separator: true })
    expect(both.map((i) => [i.label, i.icon, !!i.separator])).toEqual([
      ['Open in editor at line 3', 'edit', true],
      [SHOW_IN, 'folder-open', false],
    ])
    const gone = fileItems('/r', 'b.go', { editor: false, separator: true })
    expect(gone.map((i) => [i.label, !!i.separator])).toEqual([[SHOW_IN, true]])
    await both[0].run?.()
    await gone[0].run?.()
    expect(calls).toEqual([
      ['OpenInEditor', '/r', 'a.go', 3],
      ['ShowInFileManager', '/r', 'b.go'],
    ])
    expect(editorItem('/r', 'a.go').label).toBe('Open in editor')
    expect(showItem('/r', 'src').label).toBe(SHOW_IN)
  })
})
