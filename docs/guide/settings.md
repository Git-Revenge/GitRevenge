# Settings and shortcuts

Open **Settings** with <kbd>Ctrl</kbd>+<kbd>,</kbd> or from the command palette.

![The Settings panel at Look, its sections down the left](../img/settings-light.webp#gh-light-mode-only)
![The Settings panel at Look, its sections down the left](../img/settings-dark.webp#gh-dark-mode-only)

Its sections run down the left, the ones you're likely to want first, and one shows at a time:

| Section | What's in it | Kept |
|---|---|---|
| [Look](#look) | Theme, light or dark, zoom, text sizes and fonts, code colours, the commit graph, forge colours | On this computer |
| [Diffs](#diffs) | Reading code, formatting, moved code, the ribbon, the line diff | On this computer |
| [This repository](#this-repository) | Hidden branches, branch kinds, cleaning up, notes, bot authors, Trailer care | In the repository's git config |
| [Links](#links) | Smart links and forges | In the repository's git config or your global one, link by link |
| [Pushing](#pushing) | Where pushes go | In the repository's git config or your global one, as you choose |
| [Keyboard](#keyboard) | Changing the keyboard shortcuts | On this computer |
| [Views](#views) | The experimental views | On this computer |
| [Other apps](#other-apps) | Your editor and terminal | On this computer |
| [Git and updates](#git-and-updates) | The git executable, where clones go, checking for updates, git config | On this computer |

Under each section's title, a line says where its settings are kept. Settings opens at the section you left it on, until the app restarts.

### Saved as you go

There's no **Save** button. A change takes effect at once and is saved on its own, so a change made elsewhere while Settings is open, such as hiding a branch from its menu, isn't lost. A box you type in saves when you leave it, or a moment after you stop typing. The line at the foot of the panel says what was saved last, with **Undo** to put it back.

If a setting can't be saved, the reason shows beside it. A switch or a choice goes back to what's saved. A box you typed in keeps what you typed and gets the focus back, to put right; closing Settings stops once to say it isn't saved, and closing again keeps what's saved.

### Searching

The box above the sections finds a setting by its name, its line of explanation, or a word it's known by: **dark** finds Light or dark, **folder** finds Clone into. Every word you type must match. Each section says how many it found, and the settings found show together under their sections' names. <kbd>Escape</kbd> clears the search.

![Settings searched for "branch", finding settings under This repository, Links, Pushing and Views](../img/settings-search-light.webp#gh-light-mode-only)
![Settings searched for "branch", finding settings under This repository, Links, Pushing and Views](../img/settings-search-dark.webp#gh-dark-mode-only)

A setting that also changes in place says where, beside its name: the commit graph in the graph's view menu, reading code and hiding formatting in each diff, hidden branches in each branch's menu. Settings holds the lasting default.

## Look

| Setting | What it does |
|---|---|
| **Theme** | The look of the whole window: **Ink** (the default), **Corporate**, **Phosphor** or **High Contrast**. See [Themes](#themes). |
| **Light or dark** | System, Light or Dark, for whichever theme. Switching cross-fades the window. |
| **Zoom** | Scales the whole app, from 80% to 150%. |
| **Interface text** | Default, Larger (112%) or Largest (125%): the letters of menus, the sidebar, dialogs, commit messages and the graph, and the rows they sit in. See [Fonts and sizes](#fonts-and-sizes). |
| **Interface font** | Under Interface text: the theme's font (the default: Fraunces in Ink), any font that comes with Git Revenge, the system's own, or another font you name. |
| **Code text** | 12 to 20 pixels, 13 by default: file contents, in diffs, blame, the conflict tool, patches and the Git config editor. |
| **Code font** | Under Code text: JetBrains Mono (the default), the system's own, or another font you name. |
| **Code colours** | The colours of file contents: **Match the theme** (the default), or Ink, Ink High Contrast, Phosphor, GitHub, Gruvbox, Solarized, One, Catppuccin, Tokyo Night, Dracula or Nord. See [Code colours](#code-colours). |
| **Ground** | Under Code colours: **Follow the app** (the default), **Always dark** or **Always light**. |
| **Commit graph** | Timeline (a line for each day, and authors beside their commits) or Compact (one commit per line). Also in the graph's view menu. |
| **Mark commits that say a tool helped** | The [help mark](help-marks.md) on the graph's rows. Off hides the marks; the commit panel still lists what a commit says. On by default. |
| **Forge marks in their brands' colours** | The GitHub, GitLab and other forge marks in the [Remotes panel](remotes.md#the-remotes-panel) take their brands' colours. Off draws them in ink. Off by default. |

### Themes

A theme is the look of the whole window: its colours, its font and its shapes. Each has a light and a dark version, and **Light or dark** picks between them, or follows the system. The window changes as soon as you pick, and opens in the same theme next time.

| Theme | What it's like | Font | Code colours |
|---|---|---|---|
| **Ink** | Watercolour ink on paper: rose, teal and plum, handwritten notes, and a grain to the paper. The default. | Fraunces | Ink |
| **Corporate** | Slate and a muted steel blue, small square corners, nothing hand-drawn. Quiet enough for a screen share at work. | Inter | GitHub |
| **Phosphor** | A terminal's green on near-black, and a green-bar printout in light. Square corners, notes written as `// comments`, upper-case buttons and dotted links. | JetBrains Mono | Phosphor |
| **High Contrast** | Black and white, with every text at 7:1 or more, WCAG's highest level. Links always underlined, anything chosen outlined as well as tinted, a wide focus ring, and no animation. | Atkinson Hyperlegible | Ink High Contrast |

![The app in Ink](../img/theme-ink-light.webp#gh-light-mode-only)
![The app in Ink](../img/theme-ink-dark.webp#gh-dark-mode-only)

![The app in Corporate](../img/theme-corporate-light.webp#gh-light-mode-only)
![The app in Corporate](../img/theme-corporate-dark.webp#gh-dark-mode-only)

![The app in Phosphor](../img/theme-phosphor-light.webp#gh-light-mode-only)
![The app in Phosphor](../img/theme-phosphor-dark.webp#gh-dark-mode-only)

![The app in High Contrast](../img/theme-contrast-light.webp#gh-light-mode-only)
![The app in High Contrast](../img/theme-contrast-dark.webp#gh-dark-mode-only)

**Notes stay, in the theme's hand.** Ink writes short notes in a handwritten font, such as "both sides changed these" over the conflict tool or "history stops here" in a shallow clone. Many say something you need, so no theme hides them: Corporate and High Contrast set them as plain labels in their own font, and Phosphor as comments.

**The font follows the theme** unless you choose one. A font you pick under [Fonts and sizes](#fonts-and-sizes) stays when you change theme.

**Every theme holds its contrast.** Every text colour holds at least 4.5:1 on each surface it sits on, as WCAG asks, and 7:1 in High Contrast.

### Fonts and sizes

The interface and the code each have a size and a font of their own, so you can make commit messages easier to read without the diff growing, or the other way round.

![Settings at Look, with Interface text, Code text and their fonts, and the sample under them](../img/settings-fonts-light.webp#gh-light-mode-only)
![Settings at Look, with Interface text, Code text and their fonts, and the sample under them](../img/settings-fonts-dark.webp#gh-dark-mode-only)

**What follows which.** Code is file contents: the lines of a diff, blame, the conflict tool, patches and the Git config editor. Everything else is the interface, the graph included: its rows, lanes and avatars grow with the interface text, and it draws its words in the interface font. Hashes, keys, chips and the small capital labels stay in JetBrains Mono whichever fonts you choose, as they're there to line up, but they grow with the interface text.

**Zoom or text size.** Zoom scales the whole app, spacing and icons included, the same as zooming a web page, from 80% to 150%. The text sizes make only the letters bigger, and the rows they sit in, so more stays on the screen. Largest stops at 125%; for more, use Zoom as well.

![The app with Interface text at Largest: the sidebar, graph and commit messages larger, the diff at its usual size](../img/text-largest-light.webp#gh-light-mode-only)
![The app with Interface text at Largest: the sidebar, graph and commit messages larger, the diff at its usual size](../img/text-largest-dark.webp#gh-dark-mode-only)

**The fonts.** Each font has these choices:

- **The default**: for the interface, **the theme's** font (Fraunces in Ink, Inter in Corporate, JetBrains Mono in Phosphor, Atkinson Hyperlegible in High Contrast); for code, **JetBrains Mono**.
- For the interface, any font that **comes with Git Revenge**, whatever the theme: Fraunces, Inter, Atkinson Hyperlegible (made for readers with low vision) or JetBrains Mono. Nothing needs installing.
- **The system's**: Segoe UI and Cascadia Mono on Windows, SF Pro and SF Mono on macOS, the desktop's own on Linux. The choice names the font when it can.
- **Another font…**, for any font installed on this computer, named in the **Font name** box. It saves when you press <kbd>Enter</kbd> or leave the box.

A named font is checked when it's saved. If it's there, the row says **In use**. If it isn't, the row says so, and the default stays in use: install the font, or check the spelling. The name is kept either way, so a settings file carried to a computer that has the font uses it there.

**The sample.** Under the rows, a commit's subject, message, author and hash sit beside a few lines of a diff, in the fonts and sizes in use. Each says which font and size it is, and follows every change as you make it. Where a named font is missing, the sample names the default that stands in for it.

**Use defaults** puts them all back as they come: the Ink theme, Default, 13 px, the theme's font and JetBrains Mono, and code colours matching the theme and following the app. It's off when they already are. The line at the foot of the panel says **Theme, fonts, sizes and code colours: defaults in use**, and its **Undo** brings them all back at once.

### Code colours

File contents have colours of their own: the lines of a diff, blame, the conflict tool, patches, Find in files and the Git config editor. **Code colours** picks a family, and **Ground** picks which of its versions you see.

**Match the theme**, the default, uses the family that goes with the [theme](#themes): Ink with Ink, GitHub with Corporate, Phosphor with Phosphor and Ink High Contrast with High Contrast. Choose a family, Ink included, and it stays whatever the theme.

![Settings at Look, with the Code colours choices, the Ground row, and the sample diff in Ink Paper](../img/settings-code-colours-light.webp#gh-light-mode-only)
![Settings at Look, with the Code colours choices, the Ground row, and the sample diff in Ink Parchment](../img/settings-code-colours-dark.webp#gh-dark-mode-only)

**Ink follows the app.** Ink has two versions: **Ink Paper**, dark ink on paper, and **Ink Parchment**, light ink on dark parchment. With **Follow the app**, a light window shows code in Ink Paper and a dark window in Ink Parchment, and the code changes with the window when you switch theme. **Always dark** keeps code on parchment in a light window too, which is how Git Revenge drew it before 1.2. **Always light** keeps it on paper in a dark window.

**The families.** Each chip shows a family's light and dark grounds side by side, with four of its colours. Each family has a light and a dark version, apart from two:

| Family | Versions |
|---|---|
| **Ink** | Ink Paper and Ink Parchment |
| **Ink High Contrast** | Ink High Contrast Light and Ink High Contrast, every colour at 9:1 or more |
| **Phosphor** | Phosphor Light and Phosphor Dark |
| **GitHub** | GitHub Light and GitHub Dark |
| **Gruvbox** | Gruvbox Light and Gruvbox Dark |
| **Solarized** | Solarized Light and Solarized Dark |
| **One** | One Light and One Dark |
| **Catppuccin** | Catppuccin Latte and Catppuccin Mocha |
| **Tokyo Night** | Tokyo Night Day and Tokyo Night |
| **Dracula** | Dark only |
| **Nord** | Dark only |

A family with only a dark version stays dark: the Ground row says so, and its choices are off until you pick a family with both.

**Adjusted for contrast.** Every colour holds a contrast of at least 4.5:1, the level WCAG asks of text, on the ground and on the washes a diff lays under changed lines and words. Where a family's own colours fall short, they're made lighter or darker, keeping their hue, until they hold it. Those families' chips say **adjusted for contrast**. Solarized moves the most, as its own pairs sit near 4:1. Ink, Ink High Contrast and Phosphor are Git Revenge's own. The colours as their authors publish them, and who made each family, are in the [third-party notices](https://github.com/Git-Revenge/GitRevenge/blob/main/THIRD-PARTY-NOTICES.md).

**What follows the code colours.** Everything on the code ground: the code itself, and the line numbers, the added and removed washes, moves, renames, the conflict tool's sides and blame's authors and ages. The interface around it, such as the diff's toolbar, its colour key and the file list, keeps the window's theme. So do toasts and an error's details, which sit on the theme's dark block in either light or dark.

**The sample** under the rows is a few lines of a diff in the code colours in use, and names the version it shows, such as **Ink Paper**.

## Diffs

| Setting | What it does |
|---|---|
| **Read code to compare it** | [Diffs](diffs.md#reading-the-code) of files in the languages read as code find changes token by token, with formatting and renames told apart. Off compares whole lines, as git does. Each diff has **Code** and **Lines** to switch. On by default. The count of languages opens to their list. |
| **Hide formatting-only changes** | Diffs start with formatting hidden. Where you stage, it's never hidden. Each diff has **Hide formatting** to switch. Off by default. |
| **Find moved code** | A block that moved shows once, as a move, instead of a deletion and an addition, including code edited on the way or wrapped in new structure (see [Moved code](diffs.md#moved-code)). On by default. |
| **Ribbon between the sides** | In the split diff, bands join old lines to new ones and the sides aren't padded to line up. Off pads them. On by default. |
| **Line diff** | How [diffs](diffs.md#lines-and-words) match up lines, for files not read as code and for **Lines**: as git does (the repository's `diff.algorithm`, or Myers), or Myers, Minimal, Patience or Histogram. |

## This repository

With a repository's tab active, this section holds the settings that belong to it. With none open, it says so.

| Setting | What it does |
|---|---|
| **Hidden branches** | Patterns of branches to leave out of the sidebar and graph. Also in each branch's menu. [More](branch-care.md#hiding-branches). |
| **Branch kinds** | The patterns that decide each [branch kind](branch-care.md#branch-kinds): Trunk, Release, Environment, Docs, Bot, Feature and Bug. The row says which no longer match their defaults; **Change…** opens a box for each, and **Use defaults** puts one back. |
| **Clean up merged branches after each pull** | Deletes local branches whose upstream was deleted and that have nothing unpushed. [More](branch-care.md#cleaning-up-merged-branches). |
| **Sync notes on fetch, pull and push** | Shares git notes with the remote. [More](branch-care.md#syncing-notes). |
| **Bot authors** | Patterns of authors that aren't people. [More](#bot-authors). |
| **AI tools** | The rules the [help mark](help-marks.md) reads commits by: add a tool, add to a built-in one, or turn one off. [More](help-marks.md#telling-a-tool-git-revenge-doesnt-know). |
| **Trailer care** | How the repository's trailers are read. [More](#trailer-care). |

These are kept in the repository's git config, under `gitrevenge` keys, where the [Git Config tab](git-config.md) shows them with the rest; set them in your global config to make them your defaults everywhere.

### Bot authors

An author whose name ends in `[bot]`, such as `dependabot[bot]`, is always a bot. **Bot authors** adds your own: patterns matched against an author's name or email, with commas between them. `*` matches any run of characters and `?` any one, and case doesn't count.

| Pattern | Matches |
|---|---|
| `Release Bot` | An author with exactly that name |
| `*@bots.example.com` | Anyone committing from that domain |
| `Deploy *` | `Deploy Service`, `Deploy Runner`, … |

Two places use them. [Insights](insights.md#shipped) lists what a bot shipped with the dependency updates, and prints the patterns with a report's inputs, since they change what's in it. The Map's [Authors mode](experimental-views.md#authors) draws a bot apart and leaves it out until you ask for bots.

In git config the setting is `gitrevenge.botAuthor`, once for each pattern.

### Trailer care

**Trailer care…** opens over Settings for the repository whose tab is active; closing it comes back to Settings. Trailer care is where a repository says how its [trailers](smart-filters.md) are read: a misspelled key read as the right one, two keys read as one, what a key's values are, and whether the Smart filters panel offers it. Nothing there changes a commit.

It's also behind **Needs care** in the sidebar's Smart filters panel, and **Trailer care** in the command palette. [Smart filters](smart-filters.md#trailer-care) covers what it asks and what its table shows.

What you decide there is kept in git config as `gitrevenge-trailer` rules, in the repository's own `.git/config`:

```ini
[gitrevenge-trailer "Reviewed-by"]
	also = Reviewd-by
	kind = people
	show = panel
```

Written by hand in your global config, a rule applies to every repository, and a repository's rule for a key replaces the global one. [Where rules are kept](smart-filters.md#where-rules-are-kept) lists what each line means.

## Links

Smart links turn ticket keys and web addresses into links, wherever they turn up in commit messages, trailers and branch names. A link opens in your browser. Git Revenge only builds the address and never contacts the site.

![Settings › Links, with a link for numbered issues](../img/links-light.webp#gh-light-mode-only)
![Settings › Links, with a link for numbered issues](../img/links-dark.webp#gh-dark-mode-only)

**Web addresses** written out in full (`https://…` and `www.…`) are built in, and have a switch. Everything else is a link you add.

**Add a link…** starts from a preset:

| Preset | What it asks for |
|---|---|
| **Jira** | Your Jira address and, if you like, the project keys to match. |
| **Numbered (#123)** | The address a number goes to, with `{1}` where the number belongs. |
| **GitHub issues**, **GitLab issues** | The repository or project. **Fill in from the remote** reads it from the repository you have open. |
| **Linear** | Your workspace. |
| **Azure Boards** | Your organization and project. |

**My own pattern** takes anything else: a regular expression, and the address it opens, where `{0}` is the whole match and `{1}` the first group. Only `http` and `https` addresses are allowed.

For each link you also choose:

- **Look in:** commit messages, trailers, branch names, or any of the three.
- **Counts as a reference in Insights › Shipped:** [Shipped](insights.md#shipped) then groups items by what this link finds.
- **Save in:** your global git config, for every repository, or this repository's own config.

**Try it** shows the link at work on text you type, and says how many of the repository's recent commits match.

A bare `#123` is never linked on its own, because a number means different things in different places. Add a **Numbered (#123)** link to say where numbers go.

In the list, each link has a switch, arrows to change the order, **Edit** and **Delete**, and a button to copy it between your global config and the repository's. A repository's link replaces a global one with the same name. **Export** and **Import…** move the whole set as a file.

Links are kept in git config, in sections named `[gitrevenge-link "name"]`, so the [Git Config tab](git-config.md) shows them too.

When a branch's name holds a ticket key, the branch's right-click menu starts with the link to it.

### Forges

**Forges**, at the foot of Settings › Links, says what a server of your own runs, so its remotes [open on the web](remotes.md#forges-and-web-pages): GitLab, Gitea, Forgejo, GitHub Enterprise, Bitbucket Data Center or Azure DevOps Server. Remotes on GitHub, GitLab.com, Gitea.com, Codeberg, Bitbucket and Azure DevOps need nothing here, and a forge is never guessed from a host's name.

Under the rules, it lists the hosts of the repository's remotes that have no forge named, so starting one is a click. **Its pages are at** is only for a forge whose pages aren't at `https://` and the host, such as one you reach through an SSH alias.

A rule is kept in git config, the repository's or your global one, and a repository's rule for a host replaces the global one:

```ini
[gitrevenge-forge "git.example.com"]
	type = gitlab
	web = https://gitlab.example.com
```

`type` is `gitlab`, `gitea`, `forgejo`, `github`, `bitbucket-server` or `azure`.

## Pushing

**Settings › Pushing** says where pushes go, for **This repository** or **All my repositories** (your global config). Each row shows its git key, and is written only when you change it. A row you haven't touched says what's used now: the setting from your other config, or Git Revenge's own default where git says nothing.

![Settings › Pushing for this repository, each row with its git key and what's used while it's not set](../img/settings-pushing-light.webp#gh-light-mode-only)
![Settings › Pushing for this repository, each row with its git key and what's used while it's not set](../img/settings-pushing-dark.webp#gh-dark-mode-only)

| Row | Key | Choices |
|---|---|---|
| **Push goes to** | `remote.pushDefault` | The remote each branch tracks, or always one remote, such as your fork. |
| **On the remote, the branch is named** | `push.default` | The same as here (`simple`), the same as here, always (`current`), or whatever it tracks (`upstream`). Not set, a branch goes to the branch it tracks where it tracks one on that remote, else under the same name. `matching` and `nothing` are shown as they are; change them in the [Git Config tab](git-config.md). |
| **A branch's first push** | `push.autoSetupRemote` | Track the branch it creates, or ask where it should track. Not set, a first push publishes the branch and tracks it. |
| **Send tags with the commits they mark** | `push.followTags` | Yes or no. Not set, no. |
| **After a push, fetch the other places it went** | An app setting | When a remote also [pushes to another remote's URL](remotes.md#pushing-to-several-places), that remote is fetched after the push. Off by default. |

**Always push … to ▸** in a branch's menu sends one branch somewhere else (`branch.<name>.pushRemote`). [Where a push goes](remotes.md#where-a-push-goes) has the order these are read in.

## Keyboard

**Customize…** opens the keyboard shortcuts over Settings: every command in the palette, with its keys, and new keys recorded for any of them. Closing it comes back to Settings. See [Changing them](#changing-them), and the [keyboard shortcuts](#keyboard-shortcuts) themselves below.

## Views

A switch each for [Horizontal and Map](experimental-views.md). A view you switch on joins the graph's view menu, and nothing changes until you pick it there. Switching one off takes the graph back to Timeline or Compact. These can change or go away between versions.

## Other apps

The programs that [Open in editor and Open a terminal here](repositories.md#in-other-apps) start.

| Setting | What it does |
|---|---|
| **Editor** | How **Open in editor** opens a file: its program, then what it's given. `{file}` is the file's full path and `{line}` the line, or 1 where there's none. Without `{file}`, the path goes last. Empty, nothing opens in an editor: **Open in an editor…** comes here instead. |
| **Terminal** | What **Open a terminal here** opens. It starts in the repository's folder, and `{folder}` puts the folder's path in its command too. Empty opens this system's own: Windows Terminal, or PowerShell without it; Terminal on a Mac; on Linux the first of `x-terminal-emulator`, GNOME Terminal, Konsole, Xfce Terminal, kitty, Alacritty and xterm that's installed. |

**Fill in** puts a known editor's command in the box, and **Choose…** picks the program from a file dialog and keeps what follows it. Some commands:

| Editor | Command |
|---|---|
| VS Code | `code -g {file}:{line}` |
| Sublime Text | `subl {file}:{line}` |
| Zed | `zed {file}:{line}` |
| IntelliJ IDEA and the other JetBrains IDEs | `idea --line {line} {file}`, with the IDE's own command |
| Notepad++ | `"C:\Program Files\Notepad++\notepad++.exe" -n{line} {file}` |
| Vim in its own window | `gvim +{line} {file}` |

The program is a name on your `PATH` or a full path; a path from the current folder isn't taken. On a Mac, an app opened from the Finder has a short `PATH`, so `/opt/homebrew/bin` and `/usr/local/bin` are looked in too, where VS Code's and Homebrew's commands go. The command is checked when it's saved: that its quotes pair up, and that its program is there and is one the system can start. On Windows that's an `.exe`, or a `.cmd` or `.bat` such as VS Code's `code`.

Neither runs through a shell, so nothing in a file's name is read as a command. A batch file is run by `cmd.exe`, which reads `%` as the start of a variable even in quotes, so a file whose path has a `%` in it can't be passed to one: give the editor's `.exe` instead. An editor starts in your home folder, not the repository's, since a program may look in the folder it starts in for what it runs.

## Git and updates

| Setting | What it does |
|---|---|
| **Git executable** | Which `git` to use. Leave it empty to find it on your `PATH`. A change takes effect after a restart. |
| **Clone into** | Where new clones go. Empty means the folder of the last repository you opened. |
| **Check GitHub for a newer version at startup** | This is the only request the app makes on its own. |
| **Git config** | Git's own settings, such as your name, email and aliases. **Edit git config…** opens the [Git Config tab](git-config.md), and Settings closes, since it's a tab. |

The app's own settings, the ones kept on this computer, are saved to `settings.json`; see [where your data lives](install.md#where-your-data-lives).

## The command palette

<kbd>Ctrl</kbd>+<kbd>K</kbd> opens the command palette: every command in the app, searchable, with its shortcut if it has one. Type a few letters of what you want and press <kbd>Enter</kbd>.

![The command palette, filtered to pull commands](../img/command-palette-light.webp#gh-light-mode-only)
![The command palette, filtered to pull commands](../img/command-palette-dark.webp#gh-dark-mode-only)

## Keyboard shortcuts

On macOS, read <kbd>⌘</kbd> wherever this page says <kbd>Ctrl</kbd>. Press <kbd>Ctrl</kbd>+<kbd>/</kbd> in the app to see this list, including any keys you've changed.

| Action | Keys |
|---|---|
| Command palette | <kbd>Ctrl</kbd>+<kbd>K</kbd> |
| Keyboard shortcuts | <kbd>Ctrl</kbd>+<kbd>/</kbd> |
| Settings | <kbd>Ctrl</kbd>+<kbd>,</kbd> |
| Open repository | <kbd>Ctrl</kbd>+<kbd>O</kbd> |
| New branch | <kbd>Ctrl</kbd>+<kbd>B</kbd> |
| Search commits | <kbd>Ctrl</kbd>+<kbd>F</kbd> |
| Next or previous search match | <kbd>Enter</kbd> / <kbd>Shift</kbd>+<kbd>Enter</kbd> |
| Find in files | <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>F</kbd> |
| Next or previous match, in a file Find in files opened | <kbd>F7</kbd> / <kbd>Shift</kbd>+<kbd>F7</kbd> |
| Next or previous file Find in files found | <kbd>Alt</kbd>+<kbd>↓</kbd> / <kbd>Alt</kbd>+<kbd>↑</kbd> |
| About the selected commit's author | <kbd>Enter</kbd>, in the graph |
| Move the selection | <kbd>↑</kbd> / <kbd>↓</kbd> |
| Move a page | <kbd>Page Up</kbd> / <kbd>Page Down</kbd> |
| First or last commit | <kbd>Home</kbd> / <kbd>End</kbd> |
| The checked-out commit | <kbd>Alt</kbd>+<kbd>Home</kbd> |
| Commit the staged changes | <kbd>Ctrl</kbd>+<kbd>Enter</kbd> |
| Hide or show the right panel | <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>B</kbd> |
| Next or previous file, with a diff open | <kbd>Alt</kbd>+<kbd>↓</kbd> and <kbd>Alt</kbd>+<kbd>↑</kbd> |
| Fetch all remotes | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> |
| Pull | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> |
| Push the current branch | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>U</kbd> |
| Undo / redo | <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> |
| Word wrap in diffs | <kbd>Alt</kbd>+<kbd>Z</kbd> |
| Next or previous change, in a diff | <kbd>F7</kbd> / <kbd>Shift</kbd>+<kbd>F7</kbd> |
| Next or previous place, in the conflict tool | <kbd>F7</kbd> / <kbd>Shift</kbd>+<kbd>F7</kbd> |
| Good, bad or can't tell, during a bisect | <kbd>G</kbd> / <kbd>B</kbd> / <kbd>S</kbd> |
| Back to the graph | <kbd>Escape</kbd> |
| Next / previous tab | <kbd>Ctrl</kbd>+<kbd>Tab</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Tab</kbd> |
| Go to a tab by number | <kbd>Ctrl</kbd>+<kbd>1</kbd> to <kbd>Ctrl</kbd>+<kbd>9</kbd> |
| Close the tab | <kbd>Ctrl</kbd>+<kbd>W</kbd> |
| Start page | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>H</kbd> |
| Filter the sidebar | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd> |

In the sidebar's list, the keys are different: see [the commit graph](graph.md#branches-and-tags). In the Horizontal view, <kbd>←</kbd> and <kbd>→</kbd> take the place of <kbd>↑</kbd> and <kbd>↓</kbd>, and in the Map, <kbd>+</kbd> and <kbd>−</kbd> zoom; see [experimental views](experimental-views.md). The [interactive rebase editor](branches.md#interactive-rebase) has a letter for each choice.

### Changing them

Choose **Customize keyboard shortcuts…** from the command palette, or **Customize…** in [Settings › Keyboard](#keyboard), where it opens over Settings. Every command in the palette is listed, with its keys, including those the palette lists only while they'd do something, such as **Pop the latest stash**. Record new keys for any of them, including commands that have none yet. Changes are saved as you make them.
