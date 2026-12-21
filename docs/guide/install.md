# Installing

Git Revenge is free, and there's nothing to sign up for. Download the Windows installer or the macOS disk image from the [latest release](https://github.com/Git-Revenge/GitRevenge/releases/latest), or install with winget, Homebrew, apt or dnf. Each download is under 20 MB.

- **Windows:** install and update it with winget:

  ```sh
  winget install GitRevenge.GitRevenge
  ```

  The installer on the release, and the app in it, are signed by the project too. If you download it, SmartScreen may still warn you about a new release while its signature builds up a reputation: choose **More info**, then **Run anyway**. winget doesn't trigger that warning.

  To run it without installing, such as from a USB drive, download `GitRevenge-<version>-windows-amd64-portable.zip` instead. See [Portable on Windows](#portable-on-windows).

- **macOS:** macOS 13 (Ventura) or newer. The disk image is signed and notarized, so it opens like any other app. With [Homebrew](https://brew.sh), install and update it from the project's tap instead:

  ```sh
  brew install --cask git-revenge/tap/gitrevenge
  ```

- **Linux:** install from the project's apt or dnf repository, so updates come with the rest of your system. See [Linux](#linux).

When a new release comes out, the app tells you at startup. You can also check by hand with **Check for updates** in the command palette. That check is the only request the app makes on its own, and [Settings › Git and updates](settings.md#git-and-updates) turns it off.

## From a terminal

Installing Git Revenge also gives you a `gitrevenge` command, which opens the app from a terminal. Name a folder and its repository opens as a tab:

```sh
gitrevenge                  # just the app
gitrevenge .                # the repository you're in
gitrevenge ~/src/kernel     # a full path
gitrevenge app docs/api.md  # the repositories holding each; the last one is shown
```

A relative path is read from the folder you run the command in, and a folder inside a repository, or a file, opens that repository. Opening asks first, as it always does, about a repository whose own settings or hooks would run programs. When Git Revenge is already open, the command hands it what you asked for, brings its window forward and returns, rather than starting a second copy; on its own it just brings the window forward. A portable copy is an app of its own, apart from an installed one.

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

`gitrevenge --version` prints the version and `gitrevenge --help` the list above, without opening the app. `git revenge` does the same as `gitrevenge`, so `git revenge .` opens the repository you're in; git keeps `--help` for itself, so ask `git revenge -h` for the list.

- **Windows:** the installer adds `C:\Program Files\Git Revenge\bin` to your own `PATH`, the one for the account that installs, and uninstalling takes it off again. That folder holds only the command, which works in cmd, PowerShell and Git Bash. The machine's `PATH` isn't changed, so other accounts on the computer don't get the command; they start Git Revenge from the Start menu. A terminal that was already open doesn't see the change: open a new one.
- **macOS:** Homebrew links the command when it installs the app. If you installed from the disk image, open the command palette and choose **Install the gitrevenge command**. It writes short scripts to `/usr/local/bin/gitrevenge` and `/usr/local/bin/git-revenge`, and macOS asks for an administrator's password first, because that folder belongs to the system. If you move the app, install the command again. A command installed by Git Revenge 1.3.0 or earlier doesn't pass on the folder it was run in, or what you asked for when the app is already open: install it again to replace it, and run `brew upgrade` if Homebrew installed it.
- **Linux:** the packages install the app as `/usr/bin/gitrevenge`, and `/usr/bin/git-revenge` with it. In your file manager, **Open With › Git Revenge** on a folder opens its repository; Git Revenge doesn't make itself the app that opens folders.

## What you need

- **git 2.50 or newer.** Git Revenge doesn't bundle git. It finds the one on your `PATH`, or you can point it at a specific one in [Settings › Git and updates](settings.md#git-and-updates).
- **git-lfs**, if you want the [LFS features](remotes.md#lfs).

Check your version with:

```sh
git --version
```

## Linux

Git Revenge supports Ubuntu 24.04 and RHEL 10 with EPEL, or newer, on x86-64. RHEL 10 ships git 2.52. Ubuntu 24.04 ships 2.43, so it needs a newer git from the Git maintainers' PPA (below). Debian 13 ships 2.47 and no newer git is packaged for it, so Git Revenge 1.2 and later need Debian's next release. RHEL 9 only has WebKitGTK 4.0, which Git Revenge 1.3 and later can't use: on RHEL 9, AlmaLinux 9 or Rocky Linux 9, stay on 1.2.x, which the dnf repository keeps.

The project keeps signed apt and dnf repositories at [packages.gitrevenge.com](https://packages.gitrevenge.com). Add one once, and Git Revenge updates along with the rest of your system. Installing also brings in what the app needs, including `git`.

### Ubuntu and Debian

On Ubuntu 24.04, add the Git maintainers' PPA first, so `apt` can install a git that's new enough:

```sh
sudo add-apt-repository ppa:git-core/ppa
```

Then:

```sh
sudo install -d -m 0755 /etc/apt/keyrings
sudo curl -fsSLo /etc/apt/keyrings/gitrevenge.asc https://packages.gitrevenge.com/gitrevenge.asc
sudo tee /etc/apt/sources.list.d/gitrevenge.sources >/dev/null <<'EOF'
Types: deb
URIs: https://packages.gitrevenge.com/apt
Suites: stable
Components: main
Architectures: amd64
Signed-By: /etc/apt/keyrings/gitrevenge.asc
EOF
sudo apt update && sudo apt install gitrevenge
```

### RHEL, AlmaLinux and Rocky Linux

On RHEL 10 and its rebuilds, [turn on EPEL](#rhel-10) first. Then:

```sh
sudo curl -fsSLo /etc/yum.repos.d/gitrevenge.repo \
  "https://packages.gitrevenge.com/rpm/gitrevenge-el$(rpm -E %rhel).repo"
sudo dnf install gitrevenge
```

The first time, dnf asks you to accept the repository's key.

### The signing key

The repositories and the RPMs in them are signed with one key. Before you trust it, check that its fingerprint is:

```text
03A4 C486 592C CA4D A332  B396 1221 F135 7F3C 5ECA
```

### Without a repository

Each release also has the packages as downloads. Install one with `sudo apt install ./GitRevenge-*.deb` or `sudo dnf install ./GitRevenge-*.rpm`, and update by installing the next release the same way. These downloads aren't signed themselves; check them against the sha256 digest shown beside each one on the release page.

| System | Package |
|---|---|
| Ubuntu, Debian | `GitRevenge-<version>-linux-amd64.deb` |
| RHEL 9 (1.2.x only) | `GitRevenge-<version>-el9.x86_64.rpm` |
| RHEL 10 | `GitRevenge-<version>-el10.x86_64.rpm` |

### RHEL 10

Red Hat removed WebKitGTK from RHEL 10, so it has to come from [EPEL](https://docs.fedoraproject.org/en-US/epel/). Turn EPEL on before installing Git Revenge. On RHEL:

```sh
sudo subscription-manager repos --enable codeready-builder-for-rhel-10-$(arch)-rpms
sudo dnf install https://dl.fedoraproject.org/pub/epel/epel-release-latest-10.noarch.rpm
```

On AlmaLinux or Rocky Linux, `sudo dnf install epel-release` is enough.

### If live refresh is off

On Linux, watching a repository takes one inotify watch per folder, including ignored ones like `node_modules`. If a repository needs more than your system allows, Git Revenge tells you when you open it, and changes made outside the app won't show up on their own. To raise the limits:

```sh
printf 'fs.inotify.max_user_watches=524288\nfs.inotify.max_user_instances=512\n' | sudo tee /etc/sysctl.d/90-gitrevenge.conf
sudo sysctl --system
```

Then open the repository again.

### If the window is blank

Some graphics setups, especially with NVIDIA drivers, can leave WebKitGTK with a blank window. Start the app like this to try without its DMABUF renderer:

```sh
WEBKIT_DISABLE_DMABUF_RENDERER=1 gitrevenge
```

## Large repositories

The commit graph loads history as you scroll, so it doesn't need the whole history up front. It's still much faster to open a big repository if git has a commit-graph file for it. Write one once:

```sh
git commit-graph write --reachable
```

and have git keep it current every time you fetch:

```sh
git config fetch.writeCommitGraph true
```

## Where your data lives

Settings, project groups, recent repositories and open tabs are kept in one file:

- **Windows:** `%APPDATA%\GitRevenge\settings.json`
- **macOS:** `~/Library/Application Support/GitRevenge/settings.json`
- **Linux:** `~/.config/GitRevenge/settings.json`, or under `$XDG_CONFIG_HOME` if you set it

The window's size and position, whether it was maximised, and the screen it was on are kept beside it in `window.json`, so it opens where you left it. If that screen has gone, it opens in the middle of the main screen; if the file is damaged, where it opened the first time. On Linux under Wayland only its size and maximised state come back: Wayland leaves where a window goes to the desktop. Backups of git config files you save in the [Git Config tab](git-config.md) go in a `config-backups` folder beside it. A repository's own settings, such as its branch kinds and smart links, are kept in its git config.

The trailers on each commit, such as `Signed-off-by` and `Closes`, are read from a repository's history once and kept in a cache, so they're never read twice:

- **Windows:** `%LOCALAPPDATA%\GitRevenge\trailers`
- **macOS:** `~/Library/Caches/GitRevenge/trailers`
- **Linux:** `~/.cache/GitRevenge/trailers`, or under `$XDG_CACHE_HOME` if you set it

Each file holds one repository's commit IDs and trailer text. Nothing is written into the repository. The cache is safe to delete at any time: the app reads the history again, in the background. A file that hasn't been opened for 90 days is removed.

The window remembers its layout, such as which panel a repository had open and the mode of its smart filter, in its web view's own storage, which names a repository by its path: `%APPDATA%\gitrevenge.exe` on Windows (the uninstaller removes it), `~/Library/WebKit/com.gitrevenge.gitrevenge` on macOS, and WebKitGTK's folder for the app, usually `~/.local/share/gitrevenge`, on Linux.

The portable download keeps all of this in its own `data` folder instead; see below.

Nothing else about your repositories is stored anywhere, and nothing is sent anywhere; see [what leaves your machine](#what-leaves-your-machine). If the file is ever damaged, the app moves it aside as `settings.json.corrupt-<timestamp>` and starts with defaults.


## Portable on Windows

Each release has a portable download for Windows, `GitRevenge-<version>-windows-amd64-portable.zip`. Unzip it anywhere, such as on a USB drive, and run `gitrevenge.exe`. Nothing is installed, and nothing is written to the computer it runs on: the empty `data` folder beside the app turns on portable mode, and settings, caches, the window's place and its layout all go in it (`data\settings.json`, `data\window.json`, `data\cache`, `data\webview`). The window comes back where you left it on the same computer; on one whose screens differ, it opens on a screen there. Delete the `data` folder and the app uses the computer's own folders, like an installed copy.

The download doesn't include git. The app uses the git on the PATH, or the one that `gitPath` in `data\settings.json` names. A relative `gitPath` is taken from the app's folder, so a [PortableGit](https://git-scm.com/downloads/win) beside it is found wherever the drive is mounted:

```json
"gitPath": "PortableGit\\cmd\\git.exe"
```

It still needs WebView2, which comes with Windows 10 and 11, and git still reads its own global settings, such as your name and email, from your user folder. To update, replace `gitrevenge.exe` with the one from a newer download and keep `data`.

## What leaves your machine

Git Revenge is local-first. It makes one request of its own, and everything else that reaches the network is something you asked for. The [privacy policy](../privacy.md) covers the website and the download channels too.

| What | Where it goes | When |
|---|---|---|
| The update check | GitHub's releases API, for the latest version number | At startup, and when you choose **Check for updates**. Turn it off in [Settings › Git and updates](settings.md#git-and-updates). |
| Fetch, pull, push and clone | Your remotes, through your own `git`, credential helpers and SSH agent | When you ask for one, and a fetch after a push if you turn on [After a push, fetch the other places it went](settings.md#pushing) |
| A link | Your web browser | When you click a link, such as a [smart link](settings.md#links), one in a commit message, or a remote's [page on its forge](remotes.md#forges-and-web-pages). The app only builds the address |

Everything else stays on your machine, including the parts that could easily have reached out:

- **Rendered previews** fetch nothing. A Markdown or notebook image from the web is shown as a link, an HTML page runs in a sandbox with no network, a GeoJSON file is drawn without map tiles, and audio, video and PDFs are read from the repository.
- **The Map and Insights** are worked out from the repository alone, with no hosting service's API.
- **Find in files and the history search** run your own `git` over the repository on your disk. In a partial clone, where git would otherwise download the files it's missing, they download nothing and say where what's on your machine runs out (see [partial clones](searching-code.md#partial-clones)).
- **Forge marks and web pages** come from a remote's address and your [forge rules](settings.md#forges). No forge's API is called.
- **No telemetry.** The app keeps no usage statistics and sends no crash reports.
- **The docs site** loads its fonts from itself, not from a font service.
