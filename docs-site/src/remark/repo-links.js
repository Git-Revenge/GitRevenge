// A remark plugin for the docs site. The pages in docs/ are written to be read on GitHub, and
// some of their links leave docs/ (the README, CONTRIBUTING, source files) or point at a
// folder or a file that is not a page. None of those exist on the site, so this rewrites them
// to the same file on GitHub. Links between pages, and images, are left for Docusaurus to
// resolve.
//
// A released version's pages (versioned_docs/version-X.Y.Z, made from the tag by
// scripts/versions.mjs) link to the files at that tag, vX.Y.Z; main's link to main.
const path = require('path');

const repo = 'https://github.com/Git-Revenge/GitRevenge';
const root = path.resolve(__dirname, '../../..');
const docs = path.join(root, 'docs');
const versioned = path.join(root, 'docs-site', 'versioned_docs');
const page = /\.mdx?$/;
const image = /\.(png|jpe?g|gif|svg|webp)$/i;

// The docs folder a page belongs to, and the ref its repository links point at.
function source(from) {
  const relative = path.relative(versioned, from);
  const match = /^version-(\d+\.\d+\.\d+)$/.exec(relative.split(path.sep)[0]);
  if (match && !relative.startsWith('..')) {
    return { dir: path.join(versioned, match[0]), ref: `v${match[1]}` };
  }
  return { dir: docs, ref: 'main' };
}

function rewrite(url, from) {
  if (!url || /^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('#') || url.startsWith('/')) {
    return null;
  }
  const [target, fragment] = url.split('#');
  if (!target) {
    return null;
  }
  const { dir, ref } = source(from);
  const resolved = path.resolve(path.dirname(from), decodeURIComponent(target));
  const inDocs = resolved === dir || resolved.startsWith(dir + path.sep);
  const isFolder = url.endsWith('/') || !path.extname(resolved);
  if (inDocs && !isFolder && (page.test(resolved) || image.test(resolved))) {
    return null;
  }
  // The path in the repository, worked out from the docs folder, which is docs/ at every ref.
  const relative = path.posix.normalize(['docs', ...path.relative(dir, resolved).split(path.sep)].join('/'));
  const kind = isFolder ? 'tree' : 'blob';
  return `${repo}/${kind}/${ref}/${relative}${fragment ? `#${fragment}` : ''}`;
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
