// Opening a repository's folder and files in other programs (#1236): the file manager, the editor
// Settings names, and a terminal. The backend starts them; nothing goes through a shell, and a file
// is never opened with the system's own handler for its kind, which would run a script.
import { OpenInEditor, OpenTerminal, ShowInFileManager } from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
import { commands } from './commands.svelte'
import type { MenuItem } from './ContextMenu.svelte'
import { prefs } from './prefs.svelte'
import { session } from './session.svelte'

const platform = typeof navigator === 'undefined' ? '' : navigator.platform

/** The system's file manager, by the name it goes by there. */
export const FILE_MANAGER = /^Win/.test(platform) ? 'Explorer' : /Mac|iPhone|iPad/.test(platform) ? 'Finder' : 'the file manager'
export const SHOW_IN = `Show in ${FILE_MANAGER}`

/** Shows the repository's folder, or a file of it selected in its folder. A file that's gone
 * shows the folder it was in. */
export function showInFileManager(path: string, file = ''): Promise<unknown> {
  return session.run(() => ShowInFileManager(path, file))
}

/** Opens a file of the working tree in the editor Settings names, at a line, or the first. With
 * none named yet, Settings opens at the box for it. */
export function openInEditor(path: string, file: string, line = 0): Promise<unknown> {
  if (!prefs.editorCommand) {
    commands.openSettings('apps', 'editor-command', 'Name your editor, and Open in editor opens files in it.')
    return Promise.resolve()
  }
  return session.run(() => OpenInEditor(path, file, line))
}

/** Opens a terminal in the repository's folder: the one Settings names, or the system's own. */
export function openTerminal(path: string): Promise<unknown> {
  return session.run(() => OpenTerminal(path))
}

/** What Open in editor says: at a line when there's one, and that it goes to Settings first
 * while no editor is named. */
export function editorLabel(line = 0): string {
  if (!prefs.editorCommand) return 'Open in an editor…'
  return line > 0 ? `Open in editor at line ${line}` : 'Open in editor'
}

/** Open in editor, for a menu: at a line when there's one. */
export function editorItem(path: string, file: string, line = 0): MenuItem {
  return { label: editorLabel(line), icon: 'edit', run: () => void openInEditor(path, file, line) }
}

/** Show in the file manager, for a menu: a file or folder of the repository, or the repository. */
export function showItem(path: string, file = ''): MenuItem {
  return { label: SHOW_IN, icon: 'folder-open', run: () => void showInFileManager(path, file) }
}

/** A file's items in a menu: Open in editor, at a line when there's one, and Show in the file
 * manager. A file that isn't in the working tree, as a deleted one isn't, has only the second,
 * which shows the folder it was in. separator starts a group with them. */
export function fileItems(path: string, file: string, opts: { line?: number; editor?: boolean; separator?: boolean } = {}): MenuItem[] {
  const items = [...(opts.editor === false ? [] : [editorItem(path, file, opts.line)]), showItem(path, file)]
  if (opts.separator) items[0] = { ...items[0], separator: true }
  return items
}
