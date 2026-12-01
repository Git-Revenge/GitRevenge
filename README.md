<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Git-Revenge/.github/main/profile/banner-dark.png">
  <img src="https://raw.githubusercontent.com/Git-Revenge/.github/main/profile/banner-light.png" alt="Git Revenge: a fast, local-only desktop git client, built for very large repositories. Windows, macOS, Linux, Apache-2.0.">
</picture>

Git Revenge is a free desktop git client for Windows, macOS and Linux that stays fast on huge repositories. It runs the `git` you already have, so your config, hooks and credentials work the way they do in a terminal.

**[Download the latest release](https://github.com/Git-Revenge/GitRevenge/releases/latest)** · [Read the docs](https://gitrevenge.com) · [Take the tour](https://gitrevenge.com/docs/guide/tour)

## Why use it

- **Big repositories don't slow it down.** On the Linux kernel, 1.5 million commits, the first screen of history shows in under half a second.
- **It uses your setup.** Your git config, credential helpers and SSH agent work as they already do.
- **Nothing leaves your machine.** No accounts, no telemetry, no cloud features and no AI. The one request it makes on its own is a check for a newer release, and you can turn that off. The [privacy policy](https://gitrevenge.com/docs/privacy) has the details.
- **It's free, for work too.** Apache-2.0, with no paid tier.

## What you can do with it

- Scroll a commit graph that loads as you go, and narrow it to one folder or file.
- Stage whole files, hunks or single lines, commit, and take it back with <kbd>Ctrl</kbd>+<kbd>Z</kbd>.
- Merge, rebase and cherry-pick. A merge or rebase tells you which files will conflict before it starts.
- Read diffs that understand code in 47 languages, so moved code, renames and formatting don't drown out the real change.
- Clone a big repository in part: some of its history, one branch, or only the folders you need.
- Search the code, or search the history for the commit that added or removed some text.

That's a small part of it. The [user guide](https://gitrevenge.com) covers the rest, with pictures and step-by-step walkthroughs.

## Install

- **Windows:** `winget install GitRevenge.GitRevenge`
- **macOS:** `brew install --cask git-revenge/tap/gitrevenge`
- **Linux:** `apt` or `dnf`, from the signed repositories at [packages.gitrevenge.com](https://packages.gitrevenge.com). The [install guide](https://gitrevenge.com/docs/guide/install#linux) has the one-time setup.

The installers are also on each [release](https://github.com/Git-Revenge/GitRevenge/releases/latest). You'll need git 2.50 or newer, and `git-lfs` if you use LFS.

## Get involved

Bugs and ideas go in the [issue tracker](https://github.com/Git-Revenge/GitRevenge/issues). To build it yourself or send a change, start with the [contributing guide](CONTRIBUTING.md). Report security problems privately, as the [security policy](SECURITY.md) explains.

What changed in each release is in the [changelog](CHANGELOG.md), and the plan behind it all is in [docs/PLAN.md](docs/PLAN.md).

## License

[Apache-2.0](LICENSE)
