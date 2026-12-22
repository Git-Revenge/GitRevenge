# Git Revenge — Plan

Git Revenge is a fast, local-only desktop git client. It has a Go backend and is built to handle multiple repos, including very large ones.

This document records the decisions from the initial requirements session (2026-10-28). Architectural decisions with lasting consequences are recorded in [`docs/adr/`](adr/). Progress is tracked in GitHub issues, grouped by milestone.

## Goals

- An easy to use, powerful, fast git client.
- Works well on very large repos (see [Performance targets](#performance-targets)).
- Works across many repos, with user-defined project groups.
- Fully local: no accounts, no cloud, no telemetry.

## Non-goals

- AI features.
- Cloud features: accounts, sync, shared workspaces or hosted patches.
- Hosting-provider or issue-tracker integrations (GitHub/GitLab/Bitbucket/Jira APIs, pull requests).

## Platforms

- **Windows, macOS and Linux are first-class.** Linux means Ubuntu 24.04 with the Git PPA, and RHEL 10 with EPEL, or newer (RHEL 9 until 1.2.x) ([ADR-0010](adr/0010-linux-first-class.md)). Debian is supported again from its next release, whose own git meets the minimum.
- Requires a system `git` **>= 2.50** (2.40 before 1.2.0). `git-lfs` is required for LFS features.

## Architecture

| Concern | Decision | ADR |
|---|---|---|
| App shell | Wails 3 desktop app (WebView2 / WKWebView / WebKitGTK) | [0001](adr/0001-wails-desktop-shell.md), [0016](adr/0016-wails-3.md) |
| Git engine | System `git` CLI behind a thin Go layer | [0002](adr/0002-system-git-cli.md) |
| Frontend | Svelte 5 + TypeScript + Vite; canvas commit graph; CodeMirror 6 for diffs | [0003](adr/0003-svelte-canvas-graph.md) |
| Credentials | Existing helpers first; askpass bridge into the UI | [0004](adr/0004-askpass-bridge.md) |
| State | Local JSON settings in the OS config dir | [0005](adr/0005-local-state-and-external-changes.md) |
| Git config editing | Working copy edited through `git config --file`; validated saves with backups | [0007](adr/0007-git-config-editing.md) |
| Insights | Computed only from repository state; a pure function of the repo and explicit inputs | [0008](adr/0008-insights-from-repository-state.md) |
| Branch kinds | Six built-in kinds (Trunk, Release, Environment, Docs, Bot, Feature) matched by local per-repo patterns | [0009](adr/0009-branch-kinds.md) |
| Where settings live | A repository's settings in git config, its own over the global one; the app's own settings and state in the app's file | [0011](adr/0011-repository-settings-in-git-config.md) |
| Whose name shows | The mailmap git reads, wherever a name is shown, the Map included; Insights keeps the committed one | [0012](adr/0012-names-follow-gits-mailmap.md) |
| AI help | Read only from what a commit says (trailers and its author), by rules in git config; a positive mark, never a "human" one | [0017](adr/0017-ai-help-is-a-disclosure.md) |
| Diffs and merges | Worked out in Go over syntax tokens (gotreesitter, no cgo), line diff as the fallback; git's merge decides conflicts, token merges pre-fill suggestions | [0015](adr/0015-diffs-and-merges-read-the-code.md) |

### Backend

- **Git calls.** Every call runs with `GIT_TERMINAL_PROMPT=0`. Calls are context-cancellable and stream their output.
- **Persistent helper.** Each open repo keeps a long-lived `git cat-file --batch` process for fast object reads.
- **Per-repo operation queue.** Mutating operations are serialized, and reads run concurrently. If `index.lock` is held by another process, the app retries briefly and then reports it clearly.
- **Commit graph.** The lane layout is computed incrementally in Go while commits stream from `git log`. Only compact row data is sent to the UI.
- **Progressive loading.** The `git log` reader pauses once the graph is a set number of rows (20–50k, tunable) past the furthest row the UI has requested, and resumes as the user scrolls, so memory follows how far someone has scrolled, not repo size. Jump-to-commit, search and ref clicks load up to their target. The scrollbar total comes from `git rev-list --count`.
- **Watching for external changes.** The repo on screen gets one native recursive file-system subscription (`ReadDirectoryChangesW` on Windows, FSEvents on macOS). Changes are classified and debounced to about 150ms, and ignored files are filtered out. Where `core.fsmonitor` is enabled, it speeds up the `git status` that follows. A repo in a tab behind isn't watched: it's brought up to date when its tab is shown, and its graph is read again only if a ref has moved ([ADR-0005](adr/0005-local-state-and-external-changes.md)).
- **In-progress operations.** A merge, rebase, cherry-pick, revert or bisect that is in progress is detected even if it started outside the app.

### Frontend

- **Commit graph.** Drawn on a `<canvas>` with virtualized rows, so only the visible rows are drawn.
- **Diff, conflict and blame views.** Built with CodeMirror 6.
- **Visual design.** Until the 0.6 polish milestone, the UI is plain and functional.

## Multi-repo

- **Tabs.** Each open repo gets a tab and keeps warm backend state. Open tabs are restored on launch: the one on screen loads first, and the others load behind it one at a time.
- **Project groups.** A group is a named, local collection of repo paths, and a repo can be in several groups. A group offers a dashboard (branch, ahead/behind, dirty state, last fetch), batch fetch, batch pull (fast-forward only), and an action to open every repo in the group as tabs.
- **Not in v1:** cross-repo branch operations and cross-repo commits.

## Feature scope

**v1 (milestones 0.1 to 0.6):**
- Commit graph with search and filter, and a commit detail panel.
- Staging at file, hunk and line level, a commit composer, amend, and signing (respecting git config).
- Diffs (split and unified, plus image diffs).
- Branches, tags and remotes, including fetch, pull, push and force-with-lease.
- Merge, cherry-pick, and drag-and-drop in the graph.
- A 3-pane conflict tool.
- Stash.
- Interactive rebase, reset, revert, and reflog-based undo/redo.
- LFS and submodules.
- File history and blame.
- Clone and init.
- Command palette, keyboard shortcuts, and light/dark themes.

**Added since (milestones 0.7 to 0.11):**
- Insights for sprint reviews, rendered file previews, and a Git Config editor.
- Branch care: branch kinds, hidden branches, cleanup after a pull, notes syncing, and stacked branches.
- Worktrees, and signature verification badges.
- Linux packages.
- Ignore rules, smart links, bisect, and previews of a merge or rebase before it runs.

**Later:**
- Hooks UI.
- Gitflow.
- An integrated terminal.
- A setup UI for partial clone and sparse checkout. The app still works on repos that already use them.

## Performance targets

The reference repo is the Linux kernel (about 1.3M commits and 90k files).

| Metric | Target |
|---|---|
| First screen of the graph | < 1s |
| Graph scrolling | 60fps across the full history |
| `status` refresh (warm cache) | < 500ms |
| Switching repo tabs | Instant |
| Memory with the kernel repo open | < 500MB |

The performance check is opt-in and does not run in CI. Run it before tagging each milestone:

```sh
GITREVENGE_BENCH_REPO=/path/to/linux go test ./internal/perf -v -count=1 -timeout 30m
```

It reports time to the first 100 rows, full load, heap in use, window reads, search and refs, and fails if a target is missed.

**Progressive loading.** The reader loads ahead of the viewport instead of the whole history, rather than capping the graph at a fixed size. A fixed cap would leave jump-to-commit, search, the scrollbar total and refs on old commits with nothing to point at.
- `git log` streams into the graph until it is 30,000 rows past the furthest row the UI has asked for (`GITREVENGE_READ_AHEAD` overrides it), then the reader blocks, which blocks git on its output pipe. Asking for later rows resumes it.
- The scrollbar spans `git rev-list --count` over the same revisions while loading. It slightly overcounts stash snapshots, so the status bar calls it approximate.
- Jumping to a commit (a ref, the selection after a reload) reads on until the commit appears. Search reads the rest of the history first, so memory after a search is the full history.
- A background refresh builds off-screen and swaps in once it reaches the same point, then keeps reading on demand.
- `TestReadAhead` in `internal/perf` reports time and heap at the first pause, the estimate, and the jump to the oldest commit.
- The graph's scroll area is capped at 8M px and its position scaled beyond that, since browsers cap element height (Chromium at about 33.5M px) and 1.5M rows at 52 px is 78M px. Scaled, the wheel still moves at its normal speed.

**Kernel run, 2026-10-31** (Windows 11, Linux at c339f4010dea: 1,503,174 commits, 956 refs, with a commit-graph file; date order):

| Measure | Result | Target |
|---|---|---|
| First 100 rows | 283 ms | < 1 s |
| First pause (30,000 rows) | 857 ms, 29 MB heap | |
| Estimate known | 1.26 s | |
| Full load and layout | 22.0 s | |
| Heap, whole history loaded | 469 MB | < 500 MB |
| 100-row window read | avg 3.8 ms, worst 11.0 ms | < 16 ms |
| Search "fix" (whole history) | 156 ms | |
| Jump to the oldest commit (reads all of it) | 19.4 s | |
| Status, warm | 267 ms | < 500 ms |

**Date order (#275).** The graph moved from `--topo-order` to `--date-order` so parallel lines of history (an orphan `gh-pages`, long-running branches) interleave as they happened instead of stacking as blocks. On the kernel that puts thousands of lanes side by side instead of about 800. Snapshotting every 128 rows then took the full-history heap to 641 MB, so snapshots now spread out once the graph is wider than 1,024 lanes (`checkpointGap`), which brought it back to 469 MB. The cost is a slower full load (16.3 s → 22.0 s, since each row steps through more lanes) and slower window reads, both within target. The topo-order run from 2026-10-29 measured 328 ms, 15.5 s, 467 MB and avg 0.74 ms for the same rows.

**Pinned Trunk lanes (#282).** With the default Trunk patterns pinning `master` to column 0, merges converge into the spine instead of opening new columns, and the kernel graph narrows a lot. Same machine, same day, against `main` without pinning: full load 20.0 s → 15.2 s, heap 471 MB → 426 MB, 100-row window avg 3.8 ms → 0.8 ms (worst 10.1 → 4.4 ms). First 100 rows went from 301 ms to 387 ms, the cost of resolving the Trunk tips before `git log` starts. `TestTargets` now pins Trunk lanes as the app does.

Two fixes from this run (#78): `git log` starts only from tags HEAD can't reach, because with all 953 tags as starting points `--topo-order` walked down from each and the first rows took 1.1 s. And checkpoints store each lane as a parent position instead of a 32-byte ID, which took the full-history heap from 857 MB to 467 MB.

**What the measurements so far show:**
- **Commit-graph file.** `git log` (date order) only produces its first commits quickly when the repo has a commit-graph file (`git commit-graph write --reachable`, or `fetch.writeCommitGraph=true`). The check warns when it's missing.
- **Ref short names.** `%(refname:short)` is quadratic in the number of refs, so the app strips ref prefixes itself.
- **Tags as starting points.** Every starting point makes the ordered walk go down from it before printing anything, so old tags are expensive. Tags that HEAD reaches are left out, since their commits are in the history anyway.
- **Loose refs.** A repo with thousands of loose (unpacked) refs reads them slowly on Windows. `git pack-refs --all` fixes this, and git does it during `gc`.
- **fsmonitor and the untracked cache.** On the kernel, `git status` takes about 0.4 s with `core.fsmonitor` and `core.untrackedCache` set and about 2 s without. The status target assumes both, as git recommends for a tree this size, so the benchmark runs with the git config of whoever runs it rather than the tests' empty one (#914).

## Milestones

1. **0.1.0 Foundation:** scaffold, git CLI layer, repo open and tabs, read-only graph, commit detail, CI and release.
2. **0.2.0 Working tree:** status, staging, commit composer, diff viewer, stash.
3. **0.3.0 Branching & remotes:** branches, tags, remotes, credential prompts, merge, cherry-pick, drag-and-drop.
4. **0.4.0 History rewriting:** interactive rebase, reset, revert, undo/redo, conflict tool.
5. **0.5.0 Multi-repo & extras:** project groups and dashboard, LFS, submodules, file history and blame, clone and init.
6. **0.6.0 Polish:** visual design, themes, command palette, shortcuts, word wrap, perf pass, update check, signed releases.
7. **0.7.0 Insights:** Insights, rendered previews, the Git Config editor, settings.
8. **0.8.0 UI touch:** one button family and motion, and branch care: kinds, cleanup, notes syncing, stacks.
9. **0.9.0 Use testing and cleanup:** a new sidebar and fixes from daily use, followed by 0.9.1.
10. **0.10.0 Linux:** Linux as a first-class platform, with `.deb` and `.rpm` packages.
11. **0.11.0 Git tools:** ignore rules, smart links, bisect, merge and rebase previews, a rebuilt rebase editor and conflict tool, and a second pass on the graph.
12. **1.0.0:** experimental Map and Horizontal views, more rendered previews, a signed Windows installer, winget, and the [version promise](#what-a-version-promises).
13. **1.1.0 Smart filters and mailmap:** People and the mailmap, smart filters read from commit trailers (a panel, a graph filter, pinned keys, Trailer care), the Map's Authors mode, and a `gitrevenge` command.
14. **1.2.0 Release Polish and feature requests:** diffs that read the code in 47 languages (changed words, moves, renames and formatting told apart) and a conflict tool that suggests what it can combine, Find in files and the history search, blame through time, a timeline for a folder or file, patches and range-diff, clone options for big repositories, a pass on remotes, Settings rebuilt, interface and code fonts and sizes, code colours, and four themes.
15. **1.3.0:** the move to Wails 3 ([ADR-0016](adr/0016-wails-3.md)), a portable download for Windows, the repository's git format in the footer, and docs for each release.
16. **1.4.0:** marks on commits that say an AI tool helped ([ADR-0017](adr/0017-ai-help-is-a-disclosure.md)), JSON, YAML and TOML files as diagrams that show what changed, a `gitrevenge` command that opens repositories and goes straight to a file, commit or search, and a window that reopens where it was left.
17. **1.4.1:** a security fix for previews of HTML files, blame that looks past the commits a project lists, with a menu entry to add one, and a workflow's jobs or a Compose file's services drawn as boxes and arrows.

[CHANGELOG.md](../CHANGELOG.md) says what each release changed.

Each feature area has an epic issue. Its tasks are tracked as sub-issues, each sized for one PR.

## Workflow

- **Issues to PRs.** Each issue gets its own branch, named `<issue#>-short-slug`, and one PR that says `Closes #N` and is squash-merged into `main`.
- **Commits** follow [Conventional Commits](https://www.conventionalcommits.org/). Release notes are generated from them.
- **Merging.** Chore PRs may be merged once CI is green. Feature PRs are reviewed by the maintainer.
- **Versioning.** Semver, from `0.1.0` to `1.0.0`; [what a version promises](#what-a-version-promises) says what counts as breaking from 1.0 on.
- **Testing.**
  - Go tests run against fixture repos that are built on the fly with real git.
  - Vitest covers frontend logic.
  - CI runs on Windows, macOS and Linux.
- **Linting.** `golangci-lint`, `svelte-check` and `eslint`.

## What a version promises

From 1.0.0, Git Revenge follows [semantic versioning](https://semver.org/). It's an app, not a library, so its "public API" is what people and their setups depend on. A **major** version (2.0.0) is the only release that may break these, and its changelog marks each break with **Breaking:**:

- **Your settings.** A newer 1.x reads the `settings.json` an older one wrote, keeping your settings, project groups, recent repositories and open tabs. A 1.x may add settings; it doesn't drop or reinterpret one.
- **Repository settings in git config.** The `gitrevenge.*` keys (branch kinds, hidden branches, smart links, cleanup and notes options) keep their names and meaning, so a repository set up by one 1.x works the same in the next, and so do teammates on different 1.x versions.
- **What it runs on.** The systems under [Platforms](#platforms) and the minimum git. Dropping one waits for a major version, unless its vendor has ended support for it. One exception, decided on 2026-11-26: 1.2.0 raises the minimum git from 2.40 to 2.50, for partial clones. That leaves Debian 13, whose git is 2.47, until its next release, and Ubuntu 24.04 needs the Git PPA. A second, decided on 2026-12-12: 1.3.0 drops RHEL 9, whose only WebKitGTK, 4.0, Wails 3 can't use ([ADR-0016](adr/0016-wails-3.md)). People on RHEL 9 stay on 1.2.x, which the dnf repository keeps for them.
- **How git is used.** Git Revenge keeps running your own `git`, with your config, hooks, credential helpers and SSH agent.
- **Where it installs.** The install locations, the package names (`gitrevenge` in apt, dnf and Homebrew), and the repository and signing key at packages.gitrevenge.com.

A **minor** version (1.1.0) adds features and may change how something looks or where it sits. A **patch** version (1.0.1) only fixes bugs and security problems.

Not covered, and free to change in any release:

- **Experimental views** and anything else marked experimental. They're off until you turn them on, and may change or go away.
- **The look**: layout, colours, wording, and the order of menus and lists.
- **Keyboard shortcuts**, when one has to move to stop clashing with the system or another one. The changelog says when one does.
- **Browser storage the interface keeps for itself**, such as panel sizes and which sections are open. Losing it resets the layout, not your settings.
- **The askpass helper mode** of the `gitrevenge` binary. It's how the app talks to git, not a command for people to run.

## Distribution

- **Builds.** A GitHub Actions workflow is triggered by `v*` tags.
  - Windows: an NSIS installer, signed with the maintainer's Certum open source code signing certificate.
  - macOS: a universal `.dmg`, signed and notarized with the maintainer's Apple Developer account. A Homebrew tap (`git-revenge/tap`) follows the latest release.
  - Linux: a `.deb` for Ubuntu and Debian, and an `.rpm` for RHEL 10 (RHEL 9 had one until 1.2.x). Signed apt and dnf repositories at packages.gitrevenge.com ([Git-Revenge/packages](https://github.com/Git-Revenge/packages)) follow the latest stable release; a release notifies them and the tap as soon as it's published.
- **Update check.** At startup the app asks the GitHub API for the latest release (no identifiers beyond a User-Agent) and shows a banner with a download link when it's a newer semver version. A dismissed version isn't announced again. The startup check can be turned off from the command palette; "Check for updates" always runs. There is no auto-update.
- **Audience.** First the maintainer, then an internal team, then open source under Apache-2.0.
