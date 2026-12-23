# 0006 — A documentation website built with Docusaurus

- Status: Accepted
- Date: 2026-10-30

## Context

Git Revenge's documentation was the README and the project's own papers in `docs/`: the plan, the release process and these decisions. There was no user guide, and Markdown on GitHub has no navigation between pages, no search and no front page.

The owner's other projects (risadams/Janus, risadams/docker-registry.helm) publish their docs as a Docusaurus site on GitHub Pages, in the Ris Ink look of risadams.com. Doing the same here keeps one way of working and one theme across them.

## Decision

- **`docs-site/` holds a Docusaurus 3 site**, copied in structure and theme from Janus's: the same `custom.css` and code palette, a homepage, a navbar logo and a 404 page. The classic preset reads `../docs` directly, so the Markdown in `docs/` stays the only copy and still reads correctly on GitHub.
- **`.md` files are read as CommonMark, not MDX**, so the docs need nothing Docusaurus-specific.
- **Links that leave `docs/`** (the README, CONTRIBUTING, source files) are rewritten to GitHub by `src/remark/repo-links.js`, rather than edited in the Markdown.
- **The sidebar is written by hand** in `sidebars.js`, every page under a short label in the order a reader meets it. `src/plugins/sidebar-complete.js` fails the build if a page is in no sidebar.
- **Broken links and anchors fail the build.** The `docs` workflow builds the site on pull requests that touch it, and publishes it to the `gh-pages` branch on pushes to `main` and on release tags.
- **It's served at gitrevenge.com.** `docs-site/static/CNAME` names the domain, so every publish carries it; the deploy replaces the whole `gh-pages` branch, and without the file each publish would drop the custom domain. *Added 2026-10-30.*
- **Screenshots are generated, never taken by hand.** A script builds Tidewater, a made-up repository with fixed authors and dates (since #736 in its own repository, [Git-Revenge/demo-repos](https://github.com/Git-Revenge/demo-repos), pinned by tag), and `docs-site/scripts/screenshots.mjs` drives the app (`wails dev`) in Chrome to capture each still in a light and a dark version, and each walkthrough as an animated WebP. Retaking them all after a UI change is one command, and no real repository or person appears in them. Pages show the version matching the reader's theme by GitHub's `#gh-light-mode-only` / `#gh-dark-mode-only` convention, which `custom.css` applies on the site too. *Added 2026-10-30 (#219).*
- **Its npm dependencies are separate from the app's.** Nothing under `docs-site/` is imported by the app, and the Go and frontend builds don't need it.

## Consequences

- Easier: reading the docs, linking to a page, and finding what a page is for. A broken link in `docs/` is caught by CI.
- Harder: a second Node toolchain to keep current, and a page that renders on GitHub can fail the site's stricter link check. The theme is shared with other repositories, so a change to it is best made in all of them.
- ~~The site shows `main`'s docs, which can describe features the newest release doesn't have yet. Janus solved this with a stable version built from a `docs/vX.Y` branch (its ADR-002); that can be added here when it matters.~~ Superseded by the versioned site below.

## Addendum: a versioned site (2026-12-13, #1317)

The site showed `main`'s docs, so it described features no release had yet, and there was no way to read the docs for the version you have installed.

- **The site is versioned.** `/docs/` is the newest stable release. Every stable release from 1.0.0 on is in the version menu, at `/docs/X.Y.Z/`. `main`'s docs are the version called **Next**, at `/docs/next/`. Docusaurus marks Next as unreleased and an older release as no longer maintained, with a link to the newest.
- **Versions are made from the release tags, never committed.** Before each build, `docs-site/scripts/versions.mjs` takes each stable tag's `docs/` and `docs-site/sidebars.js` into `versioned_docs/` and `versioned_sidebars/`, which Docusaurus reads and git ignores. Release candidates and tags before v1.0.0 are left out. Unlike Janus's `docs/vX.Y` branches, releasing needs no step for the docs: the `docs` workflow already runs on release tags, so a new release becomes the default as soon as its tag is pushed.
- **A release's pages are as they shipped**, with that release's sidebar and screenshots, and their links that leave `docs/` point at the files at that release's tag, not at `main`. Only Next has an "Edit this page" link. A fix to an old release's docs isn't published, since tags don't move; the docs on `main` are where fixes go.
- **The docs workflow fetches every release's screenshots** from LFS and caches them under the list of releases. `versions.mjs` fails the build if one is still a pointer.
- Cost: each build renders every version, and the number of versions grows by one per release. With seven releases and Next, the build takes about two minutes. If it grows too long, the menu can keep only the newest patch of each minor release.

## Addendum: Docs and Internals (2026-12-23, #1438)

The docs menu held 57 pages, and 21 of them were papers about building the app: these decisions, the research, the plan and the release process. Someone looking for how to stash a file had to read past them.

- **Two sets of pages, from one folder.** Docs, at `/docs/`, is the guide, the walkthroughs and the privacy policy, for people using the app. Internals, at `/internals/`, is for people building it. The files stay together in `docs/`, so links between them work on GitHub. `docs-site/src/places.js` says which file belongs to which set, and `repo-links.js` turns a link from one to the other into the page's address.
- **Internals isn't versioned.** It has one copy, from `main`. A decision carries its own dates and is amended in place, so an old release's copy says less than today's. That copy is still in the repository at the release's tag.
- **The old addresses redirect**, in every version, with `@docusaurus/plugin-client-redirects`. GitHub Pages can't redirect, so each is a small page that does.
- **Every version uses today's menu**, less the pages it doesn't have. This replaces "with that release's sidebar" above, so the docs are arranged the same way whichever version you read. The pages themselves are still as they shipped.
- **The look is Ink and Agency's current one**, and no longer copied from Janus. Docs is rose and Internals is teal. The version menu moves beside the pages, and shows the newest patch of each minor release until asked for the rest. Each guide page says which release last changed it, worked out from the tags. The newest release's pages have an edit link too, to the page on `main`.
- **A decision's page is laid out from its first lines**: its number and title, its status and its date, in the form this one has. `docs-site/src/decisions.js` adds the part of the app it's about and the guide pages a user would want instead. The build fails if either is missing.
- **Each set has a front page.** The docs' is drawn from the version's own menu, and marks the pages its minor release changed. What a release added is written by hand, in `docs-site/src/whats-new.js`, since a tag's docs can't change. Internals lists the decisions from their files. `docs/README.md` is the same front page for a reader on GitHub.
- **Search runs in the reader's browser (#1436).** A hosted search would see what people type, which the privacy policy rules out. Pagefind makes an index of the built pages for each version and for Internals, about 6 MB in all, and a browser fetches only the parts a search needs. What's typed isn't sent, and stays after the `#` in the address, which browsers keep to themselves. GitHub can still see which parts and results were fetched, and the page says so.
- Cost: a released guide page can link to a heading in Internals, and that page can't change any more. Renaming the heading then fails the build. Give the renamed heading the old id, or leave it alone.
