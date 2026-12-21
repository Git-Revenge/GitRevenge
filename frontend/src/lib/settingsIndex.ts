// What the Settings panel holds, for its section list and its search (#1094): each setting's
// section, its name and line of explanation as the panel shows them, and the other words it's
// known by, so "dark" finds Theme and "remote" finds Push goes to.
import { EXPERIMENTS } from './graph/views'

/** The sections, most used first: Look and Diffs often, Views and Git and updates about once. */
export const SECTIONS = [
  { id: 'look', label: 'Look' },
  { id: 'diffs', label: 'Diffs' },
  { id: 'repo', label: 'This repository' },
  { id: 'links', label: 'Links' },
  { id: 'pushing', label: 'Pushing' },
  { id: 'keyboard', label: 'Keyboard' },
  { id: 'views', label: 'Views' },
  { id: 'apps', label: 'Other apps' },
  { id: 'git', label: 'Git and updates' },
] as const
export type SectionId = (typeof SECTIONS)[number]['id']

export interface Setting {
  /** The row's key in the panel. */
  id: string
  section: SectionId
  name: string
  hint: string
  /** Other words for it, which aren't on screen. */
  words: string
}

export const SETTINGS: Setting[] = [
  { id: 'uiTheme', section: 'look', name: 'Theme', hint: 'The look of the whole window: Ink, Corporate, Phosphor or High Contrast.', words: 'theme look style skin appearance colour color palette ink corporate professional plain phosphor terminal green mono high contrast accessibility low vision legible font' },
  { id: 'theme', section: 'look', name: 'Light or dark', hint: 'System, Light or Dark.', words: 'theme dark light mode colour color appearance night' },
  { id: 'zoom', section: 'look', name: 'Zoom', hint: 'Scales the whole app.', words: 'size bigger smaller text font scale' },
  { id: 'textSize', section: 'look', name: 'Interface text', hint: 'Menus, the sidebar, dialogs, commit messages and the graph.', words: 'size bigger larger largest text font typeface family serif sans system letters read accessibility sample preview reset defaults' },
  { id: 'codeSize', section: 'look', name: 'Code text', hint: 'File contents: diffs, blame, the conflict tool, patches and the Git config editor.', words: 'size bigger smaller larger text font typeface family monospace mono code diff source system letters read accessibility sample preview reset defaults' },
  { id: 'codeTheme', section: 'look', name: 'Code colours', hint: 'The colours of file contents, apart from the window’s theme, on a ground that follows the app or stays dark or light.', words: 'colour color scheme theme syntax highlighting palette ground background dark light follow ink paper parchment diff code sample preview reset defaults' },
  { id: 'density', section: 'look', name: 'Commit graph', hint: 'Timeline gives each day a line and authors beside their commits; Compact is one commit to a line.', words: 'density rows compact timeline' },
  { id: 'helpMarks', section: 'look', name: 'Mark commits that say a tool helped', hint: 'A spark in a ring on the graph’s rows, where a commit names an AI tool.', words: 'ai help assisted agent claude codex copilot cursor co-authored trailer mark spark llm' },
  { id: 'forge', section: 'look', name: 'Forge marks in their brands’ colours', hint: 'GitHub, GitLab and the like, on the Remotes panel.', words: 'colors logos icons remotes forges' },

  { id: 'diffCode', section: 'diffs', name: 'Read code to compare it', hint: 'Changes are found token by token, with formatting and renames told apart.', words: 'semantic syntax languages tokens code' },
  { id: 'diffFormat', section: 'diffs', name: 'Hide formatting-only changes', hint: 'Whitespace, line breaks and how a value is written.', words: 'whitespace formatting' },
  { id: 'moves', section: 'diffs', name: 'Find moved code', hint: 'A block that moved shows once, as a move.', words: 'moves moved' },
  { id: 'ribbon', section: 'diffs', name: 'Ribbon between the sides', hint: 'In the split view, bands join old lines to new ones.', words: 'split side by side' },
  { id: 'algorithm', section: 'diffs', name: 'Line diff', hint: 'How lines are matched up, for files not read as code and for the Lines view.', words: 'algorithm myers minimal patience histogram diff.algorithm' },

  { id: 'hidden', section: 'repo', name: 'Hidden branches', hint: 'Left out of the sidebar and the graph.', words: 'hide patterns' },
  { id: 'kinds', section: 'repo', name: 'Branch kinds', hint: 'Kinds change how branches look and behave.', words: 'trunk release environment docs bot feature bug patterns' },
  { id: 'cleanup', section: 'repo', name: 'Clean up merged branches after each pull', hint: 'Deletes a local branch once its upstream is deleted, if it has nothing unpushed.', words: 'delete tidy prune' },
  { id: 'notes', section: 'repo', name: 'Sync notes on fetch, pull and push', hint: 'Brings the remote’s notes in, and sends yours when you push.', words: 'git notes' },
  { id: 'bots', section: 'repo', name: 'Bot authors', hint: 'Authors that aren’t people.', words: 'bots dependabot renovate insights' },
  { id: 'helpRules', section: 'repo', name: 'AI tools', hint: 'How the graph’s help mark knows a tool in this repository’s commits.', words: 'ai help assisted agent rules tools claude codex copilot cursor aider trailer co-authored gitrevenge-help' },
  { id: 'care', section: 'repo', name: 'Trailer care', hint: 'How smart filters read this repository’s trailers.', words: 'smart filters trailers keys' },

  { id: 'links', section: 'links', name: 'Links', hint: 'Text in commit messages, trailers and branch names that matches a pattern becomes a link.', words: 'jira github gitlab linear azure issues tickets urls web addresses' },
  { id: 'forges', section: 'links', name: 'Forges', hint: 'What a server of your own runs, so its remotes open on the web.', words: 'gitlab gitea forgejo enterprise bitbucket self-hosted' },

  { id: 'pushDefault', section: 'pushing', name: 'Push goes to', hint: 'remote.pushDefault', words: 'remote fork' },
  { id: 'pushName', section: 'pushing', name: 'On the remote, the branch is named', hint: 'push.default', words: 'simple current upstream remote' },
  { id: 'firstPush', section: 'pushing', name: 'A branch’s first push', hint: 'push.autoSetupRemote', words: 'upstream track publish' },
  { id: 'tags', section: 'pushing', name: 'Send tags with the commits they mark', hint: 'push.followTags', words: 'tags' },
  { id: 'fetchAfter', section: 'pushing', name: 'After a push, fetch the other places it went', hint: 'For a remote that also pushes to another URL.', words: 'mirror fetch' },

  { id: 'shortcuts', section: 'keyboard', name: 'Keyboard shortcuts', hint: 'Every command in the palette, with its keys.', words: 'keys keybindings hotkeys' },

  ...EXPERIMENTS.map((x) => ({ id: `view-${x.id}`, section: 'views' as const, name: x.label, hint: x.about, words: 'experimental graph view' })),

  { id: 'editorCommand', section: 'apps', name: 'Editor', hint: 'How Open in editor opens a file: a command with {file} and {line} in it.', words: 'editor ide open file line code vscode visual studio sublime vim neovim emacs notepad jetbrains idea zed program external' },
  { id: 'terminalCommand', section: 'apps', name: 'Terminal', hint: 'What Open a terminal here opens, in the repository’s folder.', words: 'terminal shell console command prompt cmd powershell wt windows terminal iterm konsole gnome program external' },

  { id: 'gitPath', section: 'git', name: 'Git executable', hint: 'A change takes effect after restarting Git Revenge.', words: 'path binary program' },
  { id: 'cloneDir', section: 'git', name: 'Clone into', hint: 'Where new clones go.', words: 'folder directory clone' },
  { id: 'updates', section: 'git', name: 'Check GitHub for a newer version at startup', hint: 'The only request the app makes on its own.', words: 'updates version release' },
  { id: 'gitConfig', section: 'git', name: 'Git config', hint: 'Your name, email, aliases and everything else git reads. Opens the Git Config tab.', words: 'user name email alias config' },
]

/** The settings a search finds: each of its words in a setting's name, explanation or other
 * words, in any case. None for an empty search. */
export function searchSettings(query: string, settings: Setting[] = SETTINGS): Setting[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  return settings.filter((s) => {
    const text = `${s.name} ${s.hint} ${s.words}`.toLowerCase()
    return words.every((w) => text.includes(w))
  })
}
