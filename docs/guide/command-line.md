# The gitrevenge command

Installing Git Revenge also gives you a `gitrevenge` command, which opens the app from a terminal.

## Opening a repository

Name a folder and its repository opens as a tab:

```sh
gitrevenge                  # just the app
gitrevenge .                # the repository you're in
gitrevenge ~/src/kernel     # a full path
gitrevenge app docs/api.md  # the repositories holding each; the last one is shown
```

A relative path is read from the folder you run the command in, and a folder inside a repository, or a file, opens that repository. Opening asks first, as it always does, about a repository whose own settings or hooks would run programs. When Git Revenge is already open, the command hands it what you asked for, brings its window forward and returns, rather than starting a second copy; on its own it just brings the window forward. A portable copy is an app of its own, apart from an installed one.

## Going straight to something

The command can also go straight to something in the repository:

| Command | What opens |
|---|---|
| `gitrevenge log <file>` | The file's [history](history.md#file-history-and-blame), in the repository holding it. |
| `gitrevenge blame <file>[:<line>]` | [Blame](history.md#blame-through-time) of the file, scrolled to the line when you name one, as in `blame src/main.c:120`. |
| `gitrevenge show <commit>` | The commit, selected in the graph. Anything git reads as a commit works: `HEAD~2`, `v1.2.0`, a short hash. |
| `gitrevenge apply <patch>…` | The preview for [applying patches](patches.md#applying-a-series), with the files named: mail patches, or a diff. Nothing is applied until you say. |
| `gitrevenge search <text>…` | [Find in files](searching-code.md#find-in-files), looking for the text. |
| `gitrevenge clone <url> [<folder>]` | The clone dialog, with the URL filled in, and the folder too when you name one. Nothing is cloned until you say. |
| `gitrevenge init [<folder>]` | A new repository in the folder, or the one you're in, opened. A folder that already is a repository just opens, as `git init` leaves it as it was. |

`show`, `apply` and `search` work in the repository you're in. As with git, `-C <path>` runs the command as if from another folder: `gitrevenge -C ~/src/kernel show v6.1`. To open a folder named like a command, write `./log`.

## Help, and git revenge

`gitrevenge --version` prints the version and `gitrevenge --help` the list above, without opening the app. `git revenge` does the same as `gitrevenge`, so `git revenge .` opens the repository you're in; git keeps `--help` for itself, so ask `git revenge -h` for the list.

## Where it comes from

- **Windows:** the installer adds `C:\Program Files\Git Revenge\bin` to your own `PATH`, the one for the account that installs, and uninstalling takes it off again. That folder holds only the command, which works in cmd, PowerShell and Git Bash. The machine's `PATH` isn't changed, so other accounts on the computer don't get the command; they start Git Revenge from the Start menu. A terminal that was already open doesn't see the change: open a new one.
- **macOS:** Homebrew links the command when it installs the app. If you installed from the disk image, open the command palette and choose **Install the gitrevenge command**. It writes short scripts to `/usr/local/bin/gitrevenge` and `/usr/local/bin/git-revenge`, and macOS asks for an administrator's password first, because that folder belongs to the system. If you move the app, install the command again. A command installed by Git Revenge 1.3.0 or earlier doesn't pass on the folder it was run in, or what you asked for when the app is already open: install it again to replace it, and run `brew upgrade` if Homebrew installed it.
- **Linux:** the packages install the app as `/usr/bin/gitrevenge`, and `/usr/bin/git-revenge` with it. In your file manager, **Open With › Git Revenge** on a folder opens its repository; Git Revenge doesn't make itself the app that opens folders.
