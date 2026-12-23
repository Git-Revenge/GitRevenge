// Makes the Internals pages from docs/: the plan, the release process, the decisions and the
// research (#1432).
//
// Docusaurus can't build two sets of pages from one folder, so these files are copied into
// docs-site/internals/ under the names they have on the site. The copies are made before
// every build and every `npm start`, and never committed: docs/ is the only place to edit
// them. src/places.js says which files they are, and src/remark/repo-links.js reads the links
// in a copy as if it were still in docs/.
import { cpSync, globSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { internalsFile, internalsGlobs } = createRequire(import.meta.url)('../src/places.js');

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const docs = path.resolve(site, '..', 'docs');
const out = path.join(site, 'internals');

rmSync(out, { recursive: true, force: true });

const pages = globSync(internalsGlobs, { cwd: docs })
  .map((file) => file.split(path.sep).join('/'))
  .filter((file) => file.endsWith('.md'));
for (const file of pages) {
  const to = path.join(out, internalsFile(file));
  mkdirSync(path.dirname(to), { recursive: true });
  cpSync(path.join(docs, file), to);
}
console.log(`internals: ${pages.length} pages from docs/`);
