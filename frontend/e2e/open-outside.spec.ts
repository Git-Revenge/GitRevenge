import { expect, test, type Page } from '@playwright/test'
import { calls, open, showIn, type Scenario } from './support'

// #1236: a repository's folder and files in other apps: the file manager, the editor Settings
// names, and a terminal. The backend is stubbed, so nothing starts: these check what's asked of it.

const VSCODE = 'code -g {file}:{line}'
const prefs = (over: object = {}) => ({
  theme: '',
  graphDensity: '',
  experimentalViews: [],
  updateChecks: true,
  gitPath: '',
  gitInUse: '/usr/bin/git',
  cloneDir: '',
  zoom: 100,
  editorCommand: '',
  terminalCommand: '',
  terminalDefault: 'wt.exe -d .',
  ...over,
})
/** What the saves of one setting sent, in order. */
const saved = async (page: Page, field: string) => (await calls(page, 'SetPreference')).filter((c) => c[1] === field).map((c) => (c[0] as Record<string, unknown>)[field])
const section = (page: Page, name: string) => page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name, exact: true }).click()
const editorBox = (page: Page) => page.getByRole('textbox', { name: 'Editor', exact: true })
const terminalBox = (page: Page) => page.getByRole('textbox', { name: 'Terminal', exact: true })
const menu = (page: Page) => page.getByRole('menu')
const item = (page: Page, name: string) => menu(page).getByRole('menuitem', { name, exact: true })

const file = (path: string, index: string, workTree: string, more: object = {}) => ({ path, index, workTree, untracked: false, conflicted: false, submodule: false, added: 1, deleted: 0, ...more })
const workingTree = {
  status: { files: [file('src/b.txt', '.', 'M'), file('gone.txt', '.', 'D'), file('lib/sub', '.', 'M', { submodule: true, submoduleChanges: true })], oid: 'abc1234' },
  signing: { enabled: false },
  identity: { name: 'A', email: 'a@b' },
}
const row = (page: Page, name: string) => page.locator('.lists button.name', { hasText: name })

test.describe('Settings › Other apps', () => {
  test('names the editor, with what its command can ask for, and saves it', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    await section(page, 'Other apps')
    await expect(page.getByRole('heading', { name: 'Other apps', level: 3 })).toBeVisible()
    await expect(editorBox(page)).toHaveAttribute('placeholder', VSCODE)
    await expect(editorBox(page)).toHaveAccessibleDescription(/\{file\} for the file and \{line\} for the line/)
    await editorBox(page).fill('subl {file}:{line}')
    await editorBox(page).blur()
    await expect.poll(() => saved(page, 'editorCommand')).toEqual(['subl {file}:{line}'])
    await expect(page.getByRole('status').filter({ hasText: 'Editor: saved.' })).toBeVisible()
  })

  test('fills in a known editor’s command', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    await section(page, 'Other apps')
    await page.getByRole('group', { name: 'Fill in the command for' }).getByRole('button', { name: 'VS Code' }).click()
    await expect(editorBox(page)).toHaveValue(VSCODE)
    await expect.poll(() => saved(page, 'editorCommand')).toEqual([VSCODE])
  })

  test('keeps a command that can’t be used, saying why', async ({ page }) => {
    const why = 'Couldn’t find subl on your PATH. Give its full path instead.'
    await open(page, 'settings', { responses: { Preferences: prefs() }, failures: { SetPreference: why } })
    await section(page, 'Other apps')
    await editorBox(page).fill('subl {file}')
    await editorBox(page).blur()
    await expect(page.getByRole('alert').filter({ hasText: why })).toBeVisible()
    await expect(editorBox(page)).toHaveValue('subl {file}')
    await expect(editorBox(page)).toHaveAttribute('aria-invalid', 'true')
  })

  test('says what an empty Terminal opens, and puts a chosen program first', async ({ page }) => {
    const chosen = 'C:\\Tools\\Sublime Text\\subl.exe'
    await open(page, 'settings', { responses: { Preferences: prefs({ editorCommand: VSCODE }), ChooseFile: chosen } })
    await section(page, 'Other apps')
    await expect(terminalBox(page)).toHaveAttribute('placeholder', 'wt.exe -d .')
    await expect(terminalBox(page)).toHaveAccessibleDescription(/Empty is this system’s own: wt\.exe -d \./)
    // The program changes, and what it's given stays.
    await page.locator('.setting', { has: editorBox(page) }).getByRole('button', { name: 'Choose…' }).click()
    await expect(editorBox(page)).toHaveValue(`"${chosen}" -g {file}:{line}`)
    await page.locator('.setting', { has: terminalBox(page) }).getByRole('button', { name: 'Choose…' }).click()
    await expect(terminalBox(page)).toHaveValue(`"${chosen}"`)
    await expect.poll(() => saved(page, 'terminalCommand')).toEqual([`"${chosen}"`])
  })

  test('asks for a terminal where the system has none to open', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs({ terminalDefault: '' }) } })
    await section(page, 'Other apps')
    await expect(terminalBox(page)).toHaveAccessibleDescription(/No terminal was found on this system, so name one\./)
  })

  test('is found by a search for an editor’s name', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() } })
    await page.getByRole('searchbox', { name: 'Search settings' }).fill('vscode')
    await expect(editorBox(page)).toBeVisible()
    await expect(terminalBox(page)).toHaveCount(0)
  })

  test('opens at the Editor, saying why, when Open in editor sends the user there', async ({ page }) => {
    await open(page, 'settings', { responses: { Preferences: prefs() }, settingsAt: ['apps', 'editor-command', 'Name your editor, and Open in editor opens files in it.'] })
    await expect(page.getByRole('heading', { name: 'Other apps', level: 3 })).toBeVisible()
    await expect(editorBox(page)).toBeFocused()
    await expect(page.getByRole('status').filter({ hasText: 'Name your editor, and Open in editor opens files in it.' })).toBeVisible()
  })
})

test.describe('the changes panel', () => {
  const repo = (editorCommand: string): Scenario => ({ graphRows: 0, loadPrefs: true, responses: { Preferences: prefs({ editorCommand }), Refs: [], CommitSignatures: [], WorkingTree: workingTree } })

  test('opens a file in the editor, and shows it in its folder', async ({ page }) => {
    await open(page, 'repoView', repo(VSCODE))
    await row(page, 'b.txt').click({ button: 'right' })
    await item(page, 'Open in editor').click()
    await expect.poll(() => calls(page, 'OpenInEditor')).toEqual([['/r', 'src/b.txt', 0]])
    await row(page, 'b.txt').click({ button: 'right' })
    await item(page, await showIn(page)).click()
    await expect.poll(() => calls(page, 'ShowInFileManager')).toEqual([['/r', 'src/b.txt']])
  })

  test('has no editor for a file that’s gone or a submodule, only its place', async ({ page }) => {
    await open(page, 'repoView', repo(VSCODE))
    for (const name of ['gone.txt', 'sub']) {
      await row(page, name).click({ button: 'right' })
      await expect(item(page, await showIn(page))).toBeVisible()
      await expect(menu(page).getByRole('menuitem', { name: /editor/ })).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(menu(page)).toHaveCount(0)
    }
  })

  test('the palette shows the repository’s folder and opens a terminal there', async ({ page }) => {
    await open(page, 'repoView', { ...repo(VSCODE), palette: true })
    const show = await showIn(page)
    for (const [title, method, args] of [
      [show, 'ShowInFileManager', ['/r', '']],
      ['Open a terminal here', 'OpenTerminal', ['/r']],
    ] as const) {
      await page.evaluate(() => (window as unknown as { __palette: () => void }).__palette())
      const palette = page.getByRole('dialog', { name: 'Command palette' })
      await palette.getByRole('combobox').fill(title)
      await palette
        .getByRole('option')
        .filter({ has: page.locator('.title').getByText(title, { exact: true }) })
        .click()
      await expect.poll(() => calls(page, method)).toEqual([args])
    }
  })
})

test.describe('the whole app', () => {
  const restored = { tabs: [{ path: '/r', name: 'tidewater', head: 'main' }], active: '/r', failed: [], configTabId: 'gitrevenge:gitconfig', configTab: '', insightsTabId: 'gitrevenge:insights', insightsTab: '', ignoreTabId: 'gitrevenge:ignore', ignoreTab: '', peopleTabId: 'gitrevenge:people', peopleTab: '' }
  const app: Scenario = {
    graphRows: 0,
    responses: {
      Environment: { gitVersion: '2.50.0', gitPath: 'git', lfsVersion: '', minVersion: '2.30.0', problem: '' },
      Version: '1.2.3',
      RestoreSession: restored,
      Preferences: prefs(),
      Refs: [],
      CommitSignatures: [],
      WorkingTree: workingTree,
    },
  }

  test('a tab’s menu shows its folder and opens a terminal there', async ({ page }) => {
    await open(page, 'app', app)
    const tab = page.getByRole('navigation', { name: 'Open repositories' }).getByText('tidewater')
    await tab.click({ button: 'right' })
    await item(page, await showIn(page)).click()
    await expect.poll(() => calls(page, 'ShowInFileManager')).toEqual([['/r', '']])
    await tab.click({ button: 'right' })
    await item(page, 'Open a terminal here').click()
    await expect.poll(() => calls(page, 'OpenTerminal')).toEqual([['/r']])
  })

  test('with no editor named, Open in an editor… opens Settings at the box for one', async ({ page }) => {
    await open(page, 'app', app)
    await row(page, 'b.txt').click({ button: 'right' })
    await item(page, 'Open in an editor…').click()
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await expect(settings.getByRole('heading', { name: 'Other apps', level: 3 })).toBeVisible()
    await expect(editorBox(page)).toBeFocused()
    await expect(settings.getByText('Name your editor, and Open in editor opens files in it.')).toBeVisible()
    expect(await calls(page, 'OpenInEditor')).toEqual([])
  })
})

test.describe('the file views', () => {
  // A diff with changes at lines 241 and 281, as diff-first-change.spec.ts has.
  const oldLines = Array.from({ length: 300 }, (_, i) => `// tide table ${i + 1}`)
  const newLines = oldLines.map((l, i) => (i === 240 || i === 280 ? `${l}, corrected` : l))
  const text = (lines: string[]) => lines.map((l) => l + '\n').join('')
  const side = (lines: string[], exists = true) => ({ exists, text: exists ? text(lines) : '', size: exists ? text(lines).length : 0 })
  const contents = (exists = true) => ({ path: 'internal/tides/table.go', kind: 'text', old: side(oldLines), new: side(newLines, exists) })
  const block = (line: number) => ({ oldStart: line, oldEnd: line + 1, newStart: line, newEnd: line + 1 })
  const lines = { blocks: [block(240), block(280)], moves: [], renames: [], algorithm: 'histogram', engine: 'lines', language: 'Go', fallback: '', unparsed: false, added: 2, removed: 2 }
  // Deleted, every line goes.
  const gone = { ...lines, blocks: [{ oldStart: 0, oldEnd: 300, newStart: 0, newEnd: 0 }], added: 0, removed: 300 }
  const diff = (target: NonNullable<Scenario['diffTarget']>, exists = true): Scenario => ({ commandKeys: true, diffTarget: target, responses: { FileDiff: { contents: contents(exists), diff: exists ? lines : gone }, Preferences: prefs({ editorCommand: VSCODE }) } })
  const FILE = 'internal/tides/table.go'

  test('a diff of the working tree opens the file at the change in view', async ({ page }) => {
    await open(page, 'diff', diff({ mode: 'unstaged', file: FILE }))
    await page.getByRole('button', { name: 'Open in editor at line 241' }).click()
    await expect.poll(() => calls(page, 'OpenInEditor')).toEqual([['/r', FILE, 241]])
    await page.keyboard.press('F7')
    await page.getByRole('button', { name: 'Open in editor at line 281' }).click()
    await expect.poll(async () => (await calls(page, 'OpenInEditor')).at(-1)).toEqual(['/r', FILE, 281])
    await page.getByRole('button', { name: await showIn(page) }).click()
    await expect.poll(() => calls(page, 'ShowInFileManager')).toEqual([['/r', FILE]])
  })

  test('a commit’s diff opens the file at its top, its lines may be elsewhere now', async ({ page }) => {
    await open(page, 'diff', diff({ mode: 'commit', commit: 'c0ffee'.padEnd(40, '0'), file: FILE }))
    await page.getByRole('button', { name: 'Open in editor', exact: true }).click()
    await expect.poll(() => calls(page, 'OpenInEditor')).toEqual([['/r', FILE, 0]])
  })

  test('a file deleted in the working tree can be shown but not opened', async ({ page }) => {
    await open(page, 'diff', diff({ mode: 'unstaged', file: FILE }, false))
    await expect(page.getByRole('button', { name: await showIn(page) })).toBeVisible()
    await expect(page.getByRole('button', { name: /Open in editor/ })).toHaveCount(0)
  })

  test('a file Find in files opened goes to the editor at the match', async ({ page }) => {
    const found = { path: 'src/feed.js', old: { exists: true, text: '', size: 0 }, new: { exists: true, text: 'a\nb\nc\nd\ne\nf\n', size: 12 }, kind: 'text' }
    await open(page, 'foundFile', { loadPrefs: true, foundTarget: { mode: 'found', file: 'src/feed.js', line: 6 }, responses: { FileContents: found, Preferences: prefs({ editorCommand: VSCODE }) } })
    await page.getByRole('button', { name: 'Open in editor at line 6' }).click()
    await expect.poll(() => calls(page, 'OpenInEditor')).toEqual([['/repo', 'src/feed.js', 6]])
  })

  test('blame opens the file under the name it has today', async ({ page }) => {
    const A = 'a'.repeat(40)
    await open(page, 'blame', {
      loadPrefs: true,
      blameWriteAs: 'docs/today.txt',
      responses: {
        Preferences: prefs({ editorCommand: VSCODE }),
        BlameNeeds: { partial: false, versions: 0, missing: [] },
        Blame: [{ commit: A, author: 'Ana Cruz', time: 1756000000, summary: 'S', line: 'one', origLine: 1 }],
        BlameTrack: { versions: [], renamedFrom: '', workTree: false },
      },
    })
    await page.getByRole('button', { name: 'Open in editor', exact: true }).click()
    await expect.poll(() => calls(page, 'OpenInEditor')).toEqual([['/r', 'docs/today.txt', 0]])
  })
})
