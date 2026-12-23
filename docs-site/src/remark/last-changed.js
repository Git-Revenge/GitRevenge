// A remark plugin for the docs site: a line under a Docs page's first paragraph that says
// which release last changed it (#1433), so someone coming back knows whether to read it
// again. scripts/versions.mjs works that out from the release tags. Without tags, there's no
// line.
const fs = require('fs');
const path = require('path');

const site = path.resolve(__dirname, '../..');
const docs = path.resolve(site, '..', 'docs');
const versioned = path.join(site, 'versioned_docs');

function history() {
  try {
    return JSON.parse(fs.readFileSync(path.join(site, 'versions-info.json'), 'utf8'));
  } catch {
    return null;
  }
}

function sentence(info, from) {
  const [folder, ...rest] = path.relative(versioned, from).split(path.sep);
  const version = /^version-(.+)$/.exec(folder)?.[1];
  const page = (version ? rest : path.relative(docs, from).split(path.sep)).join('/');
  const change = info.changes[version || 'next']?.[page];
  if (!change || page === 'README.md') {
    return null;
  }
  const { how, release } = change;
  if (!release) {
    return how === 'new' ? 'New here, and in no release yet' : `Changed since ${info.newest}, in no release yet`;
  }
  if (how === 'first') {
    return release === version ? null : `The same since ${release}`;
  }
  return how === 'new' ? `New in ${release}` : `Last changed in ${release}`;
}

module.exports = function lastChanged() {
  const info = history();
  return (tree, file) => {
    const text = info && file.path && sentence(info, file.path);
    if (!text) {
      return;
    }
    const title = tree.children.findIndex((node) => node.type === 'heading' && node.depth === 1);
    const lede = tree.children[title + 1]?.type === 'paragraph' ? title + 1 : title;
    tree.children.splice(lede + 1, 0, {
      type: 'paragraph',
      data: { hProperties: { className: ['meta', 'last-changed'] } },
      children: [{ type: 'text', value: text }],
    });
  };
};
