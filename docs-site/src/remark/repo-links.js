// A remark plugin for the docs site. The pages in docs/ are written to be read on GitHub, and
// some of their links lead somewhere the site has elsewhere, or not at all. This rewrites:
//
// - links that leave docs/ (the README, CONTRIBUTING, source files) or point at a folder or a
//   file that isn't a page, to the same file on GitHub;
// - links between Docs and Internals, which are two sets of pages here (src/places.js), to
//   the page's address, and links to Internals' folders, to their lists at its front.
//
// Links between Docs pages, and images, are left for Docusaurus to resolve.
//
// A released version's pages (versioned_docs/version-X.Y.Z, made from the tag by
// scripts/versions.mjs) link to the files at that tag, vX.Y.Z; main's link to main. Internals
// has one copy, so every version's links to it go to the same place.
const fs = require('fs');
const path = require('path');
const { internalsFile, internalsUrl, slug, sourceFile } = require('../places');

const repo = 'https://github.com/Git-Revenge/GitRevenge';
const site = path.resolve(__dirname, '../..');
const docs = path.resolve(site, '..', 'docs');
const versioned = path.join(site, 'versioned_docs');
const internals = path.join(site, 'internals');
const page = /\.mdx?$/;
const image = /\.(png|jpe?g|gif|svg|webp)$/i;

// Internals is made from main, so its links into the guide go to main's docs: Next, or /docs/
// when there are no released versions.
const mainDocs = fs.existsSync(path.join(site, 'versions.json')) ? '/docs/next' : '/docs';

const posix = (p) => p.split(path.sep).join('/');
const inside = (dir, file) => file === dir || file.startsWith(dir + path.sep);

// Where a page is read from: the docs folder it belongs to, the ref its repository links
// point at, the file it was written as in that folder, and whether it's an Internals page.
function source(from) {
  if (inside(internals, from)) {
    const file = path.join(docs, sourceFile(posix(path.relative(internals, from))));
    return { dir: docs, ref: 'main', file, internal: true };
  }
  const relative = path.relative(versioned, from);
  const match = /^version-(\d+\.\d+\.\d+)$/.exec(relative.split(path.sep)[0]);
  if (match && !relative.startsWith('..')) {
    return { dir: path.join(versioned, match[0]), ref: `v${match[1]}`, file: from, internal: false };
  }
  return { dir: docs, ref: 'main', file: from, internal: false };
}

function rewrite(url, from) {
  if (!url || /^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('#') || url.startsWith('/')) {
    return null;
  }
  const [target, fragment] = url.split('#');
  if (!target) {
    return null;
  }
  const hash = fragment ? `#${fragment}` : '';
  const { dir, ref, file, internal } = source(from);
  const resolved = path.resolve(path.dirname(file), decodeURIComponent(target));
  const isFolder = url.endsWith('/') || !path.extname(resolved);
  const list = isFolder && { adr: 'log', research: 'research' }[posix(path.relative(dir, resolved))];
  if (list) {
    return `/internals#${list}`;
  }
  if (inside(dir, resolved) && !isFolder) {
    if (page.test(resolved)) {
      const docPath = posix(path.relative(dir, resolved));
      if (internalsFile(docPath)) {
        return internalsUrl(docPath) + hash;
      }
      return internal ? `${mainDocs}/${slug(docPath)}${hash}` : null;
    }
    if (image.test(resolved)) {
      return null;
    }
  }
  // The path in the repository, worked out from the docs folder, which is docs/ at every ref.
  const relative = path.posix.normalize(['docs', ...path.relative(dir, resolved).split(path.sep)].join('/'));
  const kind = isFolder ? 'tree' : 'blob';
  return `${repo}/${kind}/${ref}/${relative}${hash}`;
}

function walk(node, from) {
  if ((node.type === 'link' || node.type === 'definition') && typeof node.url === 'string') {
    const url = rewrite(node.url, from);
    if (url) {
      node.url = url;
    }
  }
  for (const child of node.children || []) {
    walk(child, from);
  }
}

module.exports = function repoLinks() {
  return (tree, file) => {
    if (file.path) {
      walk(tree, file.path);
    }
  };
};
