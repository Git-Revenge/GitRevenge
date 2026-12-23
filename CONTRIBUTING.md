# Contributing to Git Revenge

Thanks for helping. This page covers how work is organised; [docs/PLAN.md](docs/PLAN.md) has the scope, architecture and decisions, and [docs/adr](docs/adr) records why.

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md). Report security problems privately, as described in [SECURITY.md](SECURITY.md).

## Before you start

1. Look for an existing issue. Each feature area has an epic, and its tasks are sub-issues sized for one PR.
2. For anything not already planned, open an issue first and wait for a reply. Large unplanned PRs are hard to review and may be declined.
3. Check [docs/PLAN.md](docs/PLAN.md) for what is out of scope for v1.

## Workflow

- **One issue, one branch, one PR.** Name the branch `<issue#>-short-slug`. The PR says `Closes #N` and is squash-merged into `main`.
- **Commits** follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `chore:`, `docs:`, …). Release notes are generated from them.
- **Review.** The maintainer reviews feature and bug-fix PRs. Chore PRs may be merged once CI is green.
- **Stacked PRs** are fine. Say the merge order in the description.

## Setting up

You'll need git 2.50+, Go 1.27.4+, Node 24+, and the Wails 3 CLI at the version pinned in `go.mod`:

```sh
go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0
```

To run the app with hot reload, or build it to `build/bin/gitrevenge(.exe)` as it ships:

```sh
./run-dev.sh          # or ./run-dev.ps1 in PowerShell
node scripts/build.mjs   # add --installer on Windows for the NSIS installer (needs makensis)
```

`run-dev` installs the frontend's packages when they're missing or older than the lock file, then runs `scripts/dev.mjs`, which generates the bindings, builds the app with its icons, and serves the frontend from Vite with hot reload. Closing the window, or stopping the script, stops both. `GITREVENGE_DEV_PORT` picks another port than 5174.

To drive the running app from a script, such as to check a change against a real repository, set `GITREVENGE_DEBUG_PORT` (Windows). It opens WebView2's debugging port, so Playwright or Puppeteer can attach to the window: `chromium.connectOverCDP('http://127.0.0.1:9333')`. A production build leaves the port out. To keep your own settings and repositories out of it, give that run its own `APPDATA` and `LOCALAPPDATA`. From the page, a script can call the Go API the way the bindings do: POST to `/wails/runtime` with `{ object: 0, method: 0, args: { 'call-id': '1', methodName: 'github.com/git-revenge/gitrevenge/internal/app.App.OpenRepo', args: [path] } }`.

The Go binary embeds `frontend/dist`, so on a fresh clone build the frontend once before running Go tools directly. Then the tests:

```sh
cd frontend && npm ci && npm run build && cd ..
go test ./...
cd frontend && npm run check && npm run lint && npm test && npm run test:browser
```

Also run `golangci-lint run` and, with `npx playwright install webkit`, `npm run test:browser:webkit`. CI runs everything on Windows, macOS and Linux.

The browser tests use Edge on Windows. On macOS and Linux they use Playwright's own Chromium: run `npx playwright install chromium` once.

On Linux, the app needs GTK and WebKitGTK to build (on Ubuntu or Debian: `sudo apt install libgtk-3-dev libwebkit2gtk-4.1-dev`), and every Go build, test or lint there needs `gtk3` among its tags (Wails 3 builds against GTK 4 otherwise): `-tags "gtk3,$(cat build/tags)"`, or `GOFLAGS=-tags=gtk3` for `go test` and `golangci-lint`.

A build to hand to anyone takes the tags in `build/tags`, which pick the grammars diffs read code with and keep copyleft grammar code out. Adding a language means adding its `grammar_subset_` tag there; a test in `internal/semdiff` checks the two agree.

The user guide at [gitrevenge.com](https://gitrevenge.com) is built from `docs/` by `docs-site/`. To preview it: `cd docs-site && npm ci && npm start`. The site is versioned: it opens on the newest release, and `docs/` on `main` is the version called Next, at `/docs/next/`. Each release's docs are built from its tag by `npm run versions`, which `npm run build` runs first; `npm start` shows only `docs/` until you've run it. The guide and walkthroughs are the site's Docs. The plan, the release process, the decisions and the research are its Internals, at `/internals/`, with one copy from `main`; `npm start` copies them when it starts, so restart it to see an edit to one.

## Guidelines

- **Tests.** Go tests build fixture repositories on the fly with real git. Frontend logic is covered with Vitest. Anything about how a screen renders or responds is covered in `frontend/e2e` with Playwright, which mounts the real component in a real browser against a stubbed Go backend, so it doesn't need `wails dev`: add a mount to `harness.ts` if the component needs one, then a test. Add a test with each fix or feature.
- **Wails bindings.** `frontend/bindings` is generated from the Go API. Commit exactly what `wails3 generate bindings -ts -i -names` writes (`scripts/dev.mjs` runs it), and don't edit it by hand. CI fails if they don't match the Go code. Results are plain objects whose Go slices and maps can be `null`: handle that where the data arrives. Wails itself (the browser, the clipboard, events) is reached through `src/lib/native.ts`.
- **Git calls** go through the git layer in `internal/git`, which runs the system git ([ADR 0002](docs/adr/0002-system-git-cli.md)). Don't shell out elsewhere.
- **Events.** What the backend sends with `a.emit` isn't a binding, so Wails generates no types for it. What each event carries is declared in `frontend/src/lib/events.ts`: a new event, or a payload that changes, goes there too.
- **Match the surrounding code**: naming, comment density and idiom.
- **Accessibility.** UI changes must work with the keyboard and in both themes. See [ACCESSIBILITY.md](ACCESSIBILITY.md).
- **Performance.** The targets are in [docs/PLAN.md](docs/PLAN.md#performance-targets). Say so in the PR if a change could affect them.

## Architecture decisions

A change that alters an architectural decision should add or amend an ADR in [docs/adr](docs/adr) in the same PR.
