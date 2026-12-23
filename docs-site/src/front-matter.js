// What the docs' front page needs to know about its version, added to its front matter as the
// page is read (#1435): the pages that version's minor release changed, or for Next, the ones
// changed since the newest release. It's kept to this one page, so the rest don't carry it.
const fs = require('fs');
const path = require('path');

const site = path.resolve(__dirname, '..');
const docs = path.resolve(site, '..', 'docs');
const versioned = path.join(site, 'versioned_docs');

const minor = (version) => version.split('.').slice(0, 2).join('.');

function changedPages(version) {
  let info;
  try {
    info = JSON.parse(fs.readFileSync(path.join(site, 'versions-info.json'), 'utf8'));
  } catch {
    return [];
  }
  return Object.entries(info.changes[version] || {})
    .filter(([, { release, how }]) =>
      version === 'next' ? !release : how !== 'first' && minor(release) === minor(version),
    )
    .map(([file]) => file.replace(/\.md$/, ''));
}

module.exports = async function parseFrontMatter(params) {
  const result = await params.defaultParseFrontMatter(params);
  const folder = path.dirname(params.filePath);
  if (path.basename(params.filePath) === 'README.md') {
    const version = folder === docs ? 'next' : path.dirname(folder) === versioned && path.basename(folder).slice(8);
    if (version) {
      Object.assign(result.frontMatter, {
        title: 'Docs',
        description: 'How to use Git Revenge: walkthroughs of everyday jobs, and a guide to every part of the app.',
        changed: changedPages(version),
      });
    }
  }
  return result;
};
