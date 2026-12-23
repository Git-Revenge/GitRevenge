// Makes the Internals pages from docs/: the plan, the release process, the decisions and the
// research (#1432).
//
// Docusaurus can't build two sets of pages from one folder, so these files are copied into
// docs-site/internals/ under the names they have on the site. The copies are made before
// every build and every `npm start`, and never committed: docs/ is the only place to edit
// them. src/places.js says which files they are, and src/remark/repo-links.js reads the links
// in a copy as if it were still in docs/.
//
// A decision opens with its number and title, its status and its date. Its copy has those as
// front matter instead, and src/theme/DocItem/Content draws them (#1433). The set's front page
// is made here too, with every decision and paper listed in its front matter, for
// src/components/InternalsHome.js to draw (#1435).
import { globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { internalsFile, internalsGlobs, internalsUrl } = require('../src/places.js');
const { aboutDecision, aboutResearch } = require('../src/decisions.js');

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const docs = path.resolve(site, '..', 'docs');
const out = path.join(site, 'internals');

// JSON is YAML too, and needs no quoting rules of its own.
function frontMatter(front) {
  const lines = Object.entries(front).map(([key, value]) => `${key}: ${JSON.stringify(value)}`);
  return `---\n${lines.join('\n')}\n---\n\n`;
}

const decisions = [];

function decision(file, text) {
  const opening = /^# (\d{4}) — (.+)\n+- Status: (\w+)(.*)\n- Date: (\d{4}-\d{2}-\d{2})\n/.exec(text);
  if (!opening) {
    throw new Error(`docs/${file} should open with "# 0000 — Title", "- Status: …" and "- Date: YYYY-MM-DD"`);
  }
  const [whole, number, heading, status, more, date] = opening;
  // What the status says besides the word, as a sentence of its own.
  const note = more.replace(/^[.,\s]+/, '').replace(/^./, (c) => c.toUpperCase());
  // The newest date an amendment gives, in the status or in its heading.
  const later = `${more}\n${(text.match(/^## (?:Amendment|Addendum).*$/gm) || []).join('\n')}`;
  const amended = (later.match(/\d{4}-\d{2}-\d{2}/g) || []).sort().at(-1);
  const { area, guide } = aboutDecision(path.basename(file, '.md'));
  const facts = { number, heading, status, date, ...(amended && { amended }) };
  decisions.push({ ...facts, area, to: internalsUrl(file) });
  const front = frontMatter({ title: heading.replaceAll('`', ''), decision: { ...facts, guide } });
  return `${front}${note ? `${note}\n\n` : ''}${text.slice(whole.length).trimStart()}`;
}

rmSync(out, { recursive: true, force: true });

const pages = globSync(internalsGlobs, { cwd: docs })
  .map((file) => file.split(path.sep).join('/'))
  .filter((file) => file.endsWith('.md'));
for (const file of pages) {
  const to = path.join(out, internalsFile(file));
  const text = readFileSync(path.join(docs, file), 'utf8').replaceAll('\r\n', '\n');
  mkdirSync(path.dirname(to), { recursive: true });
  writeFileSync(to, file.startsWith('adr/') ? decision(file, text) : text);
}

const front = {
  title: 'Internals',
  description: 'Why Git Revenge is built the way it is: the plan, the decisions, the research and how a release goes out.',
  slug: '/',
  custom_edit_url: null, // no file in docs/ is behind it
  decisions: decisions.sort((a, b) => b.number.localeCompare(a.number)),
  research: pages
    .filter((file) => file.startsWith('research/'))
    .map((file) => ({ ...aboutResearch(path.basename(file, '.md')), to: internalsUrl(file) })),
};
writeFileSync(path.join(out, 'index.md'), frontMatter(front));
console.log(`internals: ${pages.length} pages from docs/`);
