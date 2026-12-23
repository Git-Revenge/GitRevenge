// Builds the docs site's released versions from the release tags (#1317).
//
// The site shows the newest stable release at /docs/, and main's docs, which may describe
// things no release has yet, as "Next" at /docs/next/. Each stable tag from v1.0.0 on is a
// version: this takes that tag's docs/ into the folder Docusaurus reads versions from
// (versioned_docs/), with a menu for it (versioned_sidebars/) and the list of them all
// (versions.json). They are made on every build and never committed, so a release needs no
// step here: once its tag exists, the next build shows it.
//
// A version's menu is today's sidebars.js without the pages that release doesn't have, so the
// docs are arranged the same way whichever version you read (#1432). The tag's own menu isn't
// used.
//
// versions-info.json, made beside them, has each release's date and, for every page of every
// version, the release that last changed it (#1433). src/remark/last-changed.js and the
// version menu show them.
//
// A checkout without tags (a shallow clone) gets no versions, and the site shows main's docs
// alone.
//
// The screenshots in docs/img are in LFS. `git archive` hands them over as images when their
// objects are in the local LFS store; the docs workflow fetches them for every tag first. A
// pointer file left behind fails the build here, rather than publishing broken images.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, globSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const docsOut = path.join(site, 'versioned_docs');
const sidebarsOut = path.join(site, 'versioned_sidebars');
const versionsFile = path.join(site, 'versions.json');
const infoFile = path.join(site, 'versions-info.json');
const root = path.resolve(site, '..');

const require = createRequire(import.meta.url);
const menu = require('../sidebars.js');
const { internalsFile } = require('../src/places.js');

// The oldest release with docs worth reading on the site.
const oldest = [1, 0, 0];

function git(args, options = {}) {
  return execFileSync('git', args, { cwd: site, maxBuffer: 64 * 1024 * 1024, ...options });
}

function stableTags() {
  let out;
  try {
    out = git(['-c', 'versionsort.suffix=-', 'tag', '--list', 'v[0-9]*', '--sort=-v:refname'], {
      stdio: ['ignore', 'pipe', 'ignore'],
    }).toString();
  } catch {
    return [];
  }
  return out
    .split('\n')
    .map((tag) => tag.trim())
    .filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag))
    .filter((tag) => {
      const parts = tag.slice(1).split('.').map(Number);
      for (let i = 0; i < 3; i++) {
        if (parts[i] !== oldest[i]) {
          return parts[i] > oldest[i];
        }
      }
      return true;
    });
}

// Writes the tag's docs/ into dir, with filters applied, so LFS files arrive as images. It
// archives the commit, from the repository's root: archived from a subfolder, git keeps only
// that subfolder, and an archived tree (`${tag}:docs`) skips .gitattributes, so its LFS
// files would stay pointers.
function extractDocs(tag, dir) {
  mkdirSync(dir, { recursive: true });
  const archive = spawnSync('git', ['archive', '--format=tar', tag, 'docs'], {
    cwd: root,
    maxBuffer: 1024 * 1024 * 1024,
  });
  if (archive.status !== 0) {
    throw new Error(`git archive ${tag}:docs failed: ${archive.stderr.toString()}`);
  }
  // tar runs inside dir rather than being handed it with -C: GNU tar (the one Git Bash finds
  // first on Windows) unquotes escapes in names, so the \v of versioned_docs\version-… in a
  // Windows path would become a vertical tab (#1337).
  const untar = spawnSync('tar', ['-x', '-f', '-', '--strip-components=1'], { cwd: dir, input: archive.stdout });
  if (untar.status !== 0) {
    throw new Error(`extracting ${tag}'s docs failed: ${untar.stderr.toString()}`);
  }
}

function lfsPointers(dir) {
  const found = [];
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name);
    const stat = statSync(file);
    if (stat.isDirectory()) {
      found.push(...lfsPointers(file));
    } else if (stat.size < 1024 && readFileSync(file).includes('git-lfs.github.com/spec')) {
      found.push(file);
    }
  }
  return found;
}

// The menu for the docs in dir, as JSON, the form a versioned sidebar takes: today's, less the
// pages that aren't there and any group that leaves empty. A page the release has and today's
// menu doesn't, since it was removed or renamed, goes in a group of its own at the end.
function sidebarJson(dir) {
  const left = new Set(
    globSync('**/*.md', { cwd: dir })
      .map((file) => file.split(path.sep).join('/'))
      .filter((file) => !internalsFile(file))
      .map((file) => file.replace(/\.md$/, '')),
  );
  const keep = (items) =>
    items.flatMap((item) => {
      if (item.type === 'doc') {
        return left.delete(item.id) ? [item] : [];
      }
      const { link, ...group } = item;
      const linked = link && left.delete(link.id) ? { link } : {};
      const inside = keep(group.items);
      return inside.length > 0 ? [{ ...group, ...linked, items: inside }] : [];
    });
  const items = keep(menu.mainSidebar);
  if (left.size > 0) {
    items.push({
      type: 'category',
      label: 'Only in this version',
      items: [...left].sort().map((id) => ({ type: 'doc', id })),
    });
  }
  return JSON.stringify({ mainSidebar: items }, null, 2) + '\n';
}

// Each page's content in a tag's docs/, as git's name for it. Two that match are the same.
function pagesAt(tag) {
  const pages = new Map();
  for (const line of git(['ls-tree', '-r', '-z', '--full-tree', tag, 'docs/']).toString().split('\0')) {
    const [, blob, file] = /^\S+ blob (\S+)\tdocs\/(.+\.md)$/.exec(line) || [];
    if (file && !internalsFile(file)) {
      pages.set(file, blob);
    }
  }
  return pages;
}

// The same for the docs here, edits not committed yet included.
function pagesHere() {
  const files = globSync('**/*.md', { cwd: path.join(root, 'docs') })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => !internalsFile(file));
  const input = files.map((file) => `docs/${file}\n`).join('');
  const blobs = git(['hash-object', '--stdin-paths'], { cwd: root, input }).toString().trim().split('\n');
  return new Map(files.map((file, i) => [file, blobs[i]]));
}

// For every version, which release each page last changed in, and whether that was its first.
// A page main has changed since the newest release has none.
function changes(tags) {
  const all = {};
  let before = null;
  let known = {};
  const versions = [...tags].reverse().map((tag) => [tag.slice(1), tag.slice(1), pagesAt(tag)]);
  for (const [name, release, pages] of [...versions, ['next', null, pagesHere()]]) {
    const now = {};
    for (const [file, blob] of pages) {
      if (before?.get(file) === blob) {
        now[file] = known[file];
      } else {
        now[file] = { release, how: !before ? 'first' : before.has(file) ? 'changed' : 'new' };
      }
    }
    all[name] = now;
    before = pages;
    known = now;
  }
  return all;
}

rmSync(docsOut, { recursive: true, force: true });
rmSync(sidebarsOut, { recursive: true, force: true });
rmSync(versionsFile, { force: true });
rmSync(infoFile, { force: true });

const tags = stableTags();
if (tags.length === 0) {
  console.log('docs versions: no release tags here, so the site shows main\'s docs alone');
  process.exit(0);
}

mkdirSync(sidebarsOut, { recursive: true });
for (const tag of tags) {
  const version = tag.slice(1);
  const dir = path.join(docsOut, `version-${version}`);
  extractDocs(tag, dir);
  const img = path.join(dir, 'img');
  const pointers = existsSync(img) ? lfsPointers(img) : [];
  if (pointers.length > 0) {
    throw new Error(
      `${tag}'s screenshots are LFS pointers, not images (fetch them with ` +
        `git lfs fetch origin ${tag} --include "docs/img/**"):\n  ` +
        pointers.slice(0, 5).map((p) => path.relative(site, p)).join('\n  '),
    );
  }
  // The front of its docs, which src/components/DocsHome.js draws. Releases up to 1.4.1 have
  // no such file.
  if (!existsSync(path.join(dir, 'README.md'))) {
    writeFileSync(path.join(dir, 'README.md'), '# Docs\n');
  }
  writeFileSync(path.join(sidebarsOut, `version-${version}-sidebars.json`), sidebarJson(dir));
}

const dates = Object.fromEntries(
  tags.map((tag) => [tag.slice(1), git(['for-each-ref', '--format=%(creatordate:short)', `refs/tags/${tag}`]).toString().trim()]),
);
const info = { newest: tags[0].slice(1), dates, changes: changes(tags) };
writeFileSync(infoFile, JSON.stringify(info, null, 1) + '\n');
writeFileSync(versionsFile, JSON.stringify(tags.map((tag) => tag.slice(1)), null, 2) + '\n');
console.log(`docs versions: ${tags.join(', ')}; ${tags[0]} is the default, main's docs are Next`);
