// Which part of the site each file in docs/ belongs to, and its address there (#1432).
//
// The site has two sets of pages made from docs/. Docs, at /docs/, is for people using the
// app, with a version for every release. Internals, at /internals/, is for people building
// it: the plan, the release process, the decisions and the research. It has one copy, made
// from main. The files themselves stay together in docs/, where GitHub shows them.
//
// Everything that needs to know the difference reads it here: scripts/internals.mjs, which
// makes Internals' pages, src/remark/repo-links.js, which points links at the right place,
// and docusaurus.config.js, for the redirects from the addresses these pages used to have.
//
// Paths here are relative to docs/, with forward slashes.

// The folders and files that are Internals, and what each is called there.
const folders = { adr: 'decisions', research: 'research' };
const files = { 'PLAN.md': 'plan.md', 'RELEASING.md': 'releasing.md' };

// Glob patterns for the files Docs leaves out.
const internalsGlobs = [...Object.keys(folders).map((f) => `${f}/**`), ...Object.keys(files)];

// The file an Internals page is made as, from its file in docs/; null for a Docs page.
function internalsFile(docPath) {
  if (Object.hasOwn(files, docPath)) {
    return files[docPath];
  }
  const slash = docPath.indexOf('/');
  const folder = docPath.slice(0, slash);
  return slash > 0 && Object.hasOwn(folders, folder) ? folders[folder] + docPath.slice(slash) : null;
}

// The other way: the file in docs/ that an Internals page was made from.
function sourceFile(internalsPath) {
  for (const [from, to] of Object.entries(files)) {
    if (internalsPath === to) {
      return from;
    }
  }
  for (const [from, to] of Object.entries(folders)) {
    if (internalsPath.startsWith(`${to}/`)) {
      return from + internalsPath.slice(to.length);
    }
  }
  throw new Error(`no file in docs/ is known for the Internals page ${internalsPath}`);
}

// A page's address below its set: without .md, a decision's number or a folder's README.
function slug(file) {
  return file
    .replace(/\.md$/, '')
    .replace(/(^|\/)\d+-/, '$1')
    .replace(/(^|\/)README$/, '');
}

// The address of an Internals page on the site, from its file in docs/.
const internalsUrl = (docPath) => `/internals/${slug(internalsFile(docPath))}`;

module.exports = { internalsGlobs, internalsFile, internalsUrl, slug, sourceFile };
