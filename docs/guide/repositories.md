# Repositories and tabs

## Opening a repository

![The start page: Open, Clone and New repository, recent repositories, and a group](../img/start-page-light.webp#gh-light-mode-only)
![The start page: Open, Clone and New repository, recent repositories, and a group](../img/start-page-dark.webp#gh-dark-mode-only)

The start page has three ways in:

- **Open repository** picks a folder that's already a git repository (<kbd>Ctrl</kbd>+<kbd>O</kbd>).
- **Clone a repository** takes a URL and a folder. Where it clones to by default is set in [Settings › Git and updates](settings.md#git-and-updates). Its **Options** clone less of a big repository: part of the history, file contents only when needed, one branch or some folders. [Cloning a big repository](big-repositories.md) says what each costs.
- **New repository** runs `git init` in a folder you choose.

Repositories you open are listed under **Recent**, so you can get back to them in one click.

### A repository that runs programs of its own

Git takes orders from a repository's own `.git/config` and hooks: a program to run whenever files are checked for changes, a filter for every file, a script on each commit. A clone never brings these along, so in a repository you cloned they are there only if you put them there. A repository that reaches you with its `.git` folder already made, in an archive or on a shared drive, has whatever its maker put there, and opening it in any git tool runs them.

So the first time you open a repository that Git Revenge didn't clone or create, it reads the repository's config and lists its hooks before running anything there. If it finds none of these, the repository opens as usual. If it finds some, it shows each one, with what it does, and asks:

- **Don't open** leaves the repository closed. Nothing in it has been run.
- **Trust and open** opens it, and remembers your answer for that repository.

It asks once, at first contact. A repository you've opened is yours from then on: a hook manager or Git LFS you set up in it later doesn't bring the question back.

What it asks about: settings that name a program (such as `core.fsmonitor`, `core.sshCommand`, `core.hooksPath`, hooks named in the config, filters, merge and diff drivers, credential helpers and aliases), settings that pull in other config files, send fetches and pushes somewhere else, or change how git checks who it's connecting to (`include.path`, `url.<base>.insteadOf`, `http.proxy`, `http.sslVerify`), and hook scripts.

It also asks about a setting that names a file git reads, or a place it fetches from, when that isn't plainly a file or folder on this computer: when it's on another computer, a device or a pipe, or a link leads to it. On Windows, reaching another computer makes the system sign in to it as you, and a pipe can keep git waiting. These are the ignore and attributes files (`core.excludesFile`, `core.attributesFile`), `diff.orderFile`, `mailmap.file`, `blame.ignoreRevsFile`, the fsck skip lists, an SSH signing key (`user.signingKey`), `fetch.bundleURI`, and Git LFS's and submodules' addresses. A plain file in the repository, such as the `.git-blame-ignore-revs` many projects suggest, is fine. `gc.repackFilterTo`, a folder git writes some of the repository's contents to, is always asked about.

It works from the settings known to be harmless, not from a list of dangerous ones. Git Revenge knows every setting git and Git LFS document, and asks about any of theirs it doesn't know to be harmless. So a setting a newer git adds is asked about until Git Revenge has been taught what it does: you may be asked about a setting that turns out to be harmless, and the question says when that's why. Settings other tools keep in the config for themselves, such as git-flow's, aren't git's to act on and aren't asked about. Nor are Git LFS's own filter and hooks. A repository's `commit.template` isn't asked about because it's never read: only yours is (see [A commit template](changes.md#a-commit-template)).

git runs commands in more places than the repository's own config covers, so the question reads those too: repositories nested inside this one (submodules, and folders that are repositories of their own), the git folders of its submodules, its linked working trees' own settings, and the folders its remotes point at on this computer, since pushing to one runs that folder's hooks. That includes its submodules' remotes, which a push can push to first, a folder that a setting such as `branch.main.pushRemote` names in place of a remote, and remotes kept in git's older `.git/remotes` and `.git/branches` files. Each finding says where it is. A remote that's a shared folder on another computer is asked about without being looked into: on Windows, even looking would make the system sign in to that computer as you.

Repositories you had already opened before this was added are trusted as they stand.

The repositories you've opened or trusted are listed in `settings.json` under `trustedRepos`; see [where your data lives](install.md#where-your-data-lives). Remove a line to be asked again.

## Tabs

Every repository opens in its own tab, and the tabs come back when you restart the app.

| Action | Keys |
|---|---|
| Next tab | <kbd>Ctrl</kbd>+<kbd>Tab</kbd> |
| Previous tab | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Tab</kbd> |
| Close the current tab | <kbd>Ctrl</kbd>+<kbd>W</kbd> |
| Back to the start page | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>H</kbd> |

## In other apps

To go from the app to the same place in your file manager, your editor or a terminal:

| | Where |
|---|---|
| **Show in Explorer** (Finder on a Mac, the file manager on Linux) | A tab's right-click menu and the command palette, for the repository's folder. A file's menu in the changes panel, a commit's file list and Find in files, and the button beside a diff's name, for the file, selected in its folder. A folder heading's menu, for that folder. A file that's gone shows the folder it was in. |
| **Open in editor** | A file's menu in the changes panel, a commit's file list and Find in files, and the buttons beside a diff's, a blame's or a found file's name. |
| **Open a terminal here** | A tab's right-click menu and the command palette. It opens in the repository's folder. |

**Open in editor** opens the file as it is in the working tree, with the editor you name in [Settings › Other apps](settings.md#other-apps); until you name one, it's **Open in an editor…** and takes you there. It opens at a line where the line is the working tree's: the change you're on in a diff of unstaged changes, the line Find in files found when it searched the working tree, the lines you picked in a blame of the newest version. Anywhere else the line may have moved since, so the file opens at its top. A file deleted in the working tree, or a submodule, has no **Open in editor**.

None of these hands a file to the program your system opens its kind with, which would run a script or follow a shortcut, and none reads git's `core.editor`, which a repository's own config can set. The terminal is the one in [Settings › Other apps](settings.md#other-apps), or your system's own. A path that leads out of the repository, through `..` or a link, isn't opened.

## Groups and the dashboard

If you work across several related repositories, put them in a group. On the start page, choose **New group**, then **Add…** to add repositories to it.

Hover over a group or one of its repositories and drag its grip to change the order. From the keyboard, a group's **…** menu has **Move earlier** and **Move later**, and <kbd>Alt</kbd>+<kbd>↑</kbd> or <kbd>Alt</kbd>+<kbd>↓</kbd> moves the focused repository. A group's order is also the order **Open all** opens its tabs and its dashboard lists its repositories.

![Dragging a repository to the end of its group, then dragging the group past another](../img/reorder-light.webp#gh-light-mode-only)
![Dragging a repository to the end of its group, then dragging the group past another](../img/reorder-dark.webp#gh-dark-mode-only)

![A group's dashboard](../img/group-dashboard-light.webp#gh-light-mode-only)
![A group's dashboard](../img/group-dashboard-dark.webp#gh-dark-mode-only)

A group's **Dashboard** shows each repository's branch, how many uncommitted changes it has, and when it was last fetched. From there you can fetch or pull them all at once. Pulls here are fast-forward only: a repository whose branch has diverged is reported, never merged. Click a repository's row to open it as a tab; **Open all as tabs** opens every repository in the group. The walkthrough [Look after several repositories](../walkthroughs/several-repositories.md) goes through it step by step.

## Worktrees

A worktree is a second working folder for the same repository, so you can have two branches checked out side by side. **Manage worktrees…** in the command palette lists them, adds new ones, opens one in a tab, and removes linked ones you're done with.

The **Repository** panel of the sidebar lists them, with each one's branch, and a rose dot marks the one this window has open. Click one to open it as a tab, or right-click it to remove it.

![The Repository panel, listing two worktrees and their branches](../img/sidebar-repository-light.webp#gh-light-mode-only)
![The Repository panel, listing two worktrees and their branches](../img/sidebar-repository-dark.webp#gh-dark-mode-only)

## Changes made outside the app

Git Revenge watches each open repository. If you commit, check out or rebase in a terminal or another tool, the app picks it up within about a second, with no refresh button needed. If a merge, rebase, cherry-pick, revert or bisect is in progress, even one you started elsewhere, a strip at the top says what it is and where it stands, with **Continue**, **Skip** and **Abort**. See [While a merge or rebase is in progress](conflicts.md#while-a-merge-or-rebase-is-in-progress).
