// Builds the docs site's released versions from the release tags (#1317).
//
// The site shows the newest stable release at /docs/, and main's docs, which may describe
// things no release has yet, as "Next" at /docs/next/. Each stable tag from v1.0.0 on is a
// version: this takes that tag's docs/ and its sidebar into the folders Docusaurus reads
// versions from (versioned_docs/, versioned_sidebars/ and versions.json). They are made on
// every build and never committed, so a release needs no step here: once its tag exists, the
// next build shows it.
//
// A checkout without tags (a shallow clone) gets no versions, and the site shows main's docs
// alone.
//
// The screenshots in docs/img are in LFS. `git archive` hands them over as images when their
// objects are in the local LFS store; the docs workflow fetches them for every tag first. A
// pointer file left behind fails the build here, rather than publishing broken images.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const docsOut = path.join(site, 'versioned_docs');
const sidebarsOut = path.join(site, 'versioned_sidebars');
const versionsFile = path.join(site, 'versions.json');
const root = path.resolve(site, '..');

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

// Reads the tag's sidebars.js as Docusaurus would, and returns it as JSON, the form a
// versioned sidebar takes.
function sidebarJson(tag, scratch) {
  const file = path.join(scratch, `sidebars-${tag}.cjs`);
  writeFileSync(file, git(['show', `${tag}:docs-site/sidebars.js`]));
  const sidebars = createRequire(import.meta.url)(file);
  return JSON.stringify(sidebars, null, 2) + '\n';
}

rmSync(docsOut, { recursive: true, force: true });
rmSync(sidebarsOut, { recursive: true, force: true });
rmSync(versionsFile, { force: true });

const tags = stableTags();
if (tags.length === 0) {
  console.log('docs versions: no release tags here, so the site shows main\'s docs alone');
  process.exit(0);
}

const scratch = path.join(tmpdir(), `gitrevenge-docs-versions-${process.pid}`);
mkdirSync(scratch, { recursive: true });
mkdirSync(sidebarsOut, { recursive: true });
try {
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
    writeFileSync(path.join(sidebarsOut, `version-${version}-sidebars.json`), sidebarJson(tag, scratch));
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

writeFileSync(versionsFile, JSON.stringify(tags.map((tag) => tag.slice(1)), null, 2) + '\n');
console.log(`docs versions: ${tags.join(', ')}; ${tags[0]} is the default, main's docs are Next`);
