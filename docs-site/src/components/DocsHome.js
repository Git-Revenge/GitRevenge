import React from 'react';
import Link from '@docusaurus/Link';
import { useDoc, useDocsSidebar, useDocsVersion } from '@docusaurus/plugin-content-docs/client';
import DocVersionBanner from '@theme/DocVersionBanner';
import Heading from '@theme/Heading';
import { useSearchKeys, useSearchUrl } from './search';
import VersionMenu from './VersionMenu';
import whatsNew from '../whats-new';

// The front of the docs, for each version (#1435). It's drawn from that version's own menu, so
// it only ever offers pages the version has.

const first = [
  ['guide/install', '1. Install it', 'Windows, macOS and Linux, and a git that’s recent enough.'],
  ['guide/tour', '2. Tour the window', 'Every part of it, numbered, in one picture.'],
  [
    'walkthroughs/README',
    '3. Practise on Tidewater',
    'Build a made-up repository in under a minute, and break it as often as you like.',
  ],
];

// Each walkthrough as something a reader would say they want. One that isn't here shows under
// its name in the menu.
const jobs = {
  'walkthroughs/first-commit': ['Commit part of a file', 'Stage a hunk or a few lines, and leave the rest.'],
  'walkthroughs/tidy-a-branch': [
    'Tidy a branch before I share it',
    'Squash fixups, drop a debugging commit, reword a “wip”.',
  ],
  'walkthroughs/resolve-a-conflict': [
    'Resolve a merge conflict',
    'Merge a branch that changed the same lines as yours.',
  ],
  'walkthroughs/undo-a-mistake': ['Undo a mistake', 'Take back a merge, and find work you thought you’d lost.'],
  'walkthroughs/find-a-commit': ['Find a commit', 'Search by message, author, SHA or trailer.'],
  'walkthroughs/find-what-broke': ['Find what broke it', 'Bisect down to the one commit that brought in a bug.'],
  'walkthroughs/one-person-two-names': [
    'Join one person’s two names',
    'For someone who committed under two addresses, with a mailmap.',
  ],
  'walkthroughs/read-the-changelog': [
    'Read the changelog down the history',
    'Filter to every fix that closed an issue, then pin a key to the rows.',
  ],
  'walkthroughs/several-repositories': ['Look after several repositories', 'Fetch and pull a whole group at once.'],
  'walkthroughs/busy-repository': [
    'Find my way round a busy one',
    'See every branch at once on the Map, then follow one.',
  ],
};

const minor = (version) => version.split('.').slice(0, 2).join('.');
const patch = (version) => Number(version.split('.')[2]);

// Text with `code` in it.
const withCode = (text) => text.split('`').map((part, i) => (i % 2 ? <code key={part}>{part}</code> : part));

export default function DocsHome() {
  const { version, label } = useDocsVersion();
  const searchUrl = useSearchUrl();
  const searchKeys = useSearchKeys();
  const { frontMatter } = useDoc();
  const { items } = useDocsSidebar();
  const groups = items.filter(({ type }) => type === 'category');
  const walkthroughs = groups.find(({ label }) => label === 'Walkthroughs');
  const guide = groups.filter((group) => group !== groups[0] && group !== walkthroughs);

  // Where each page of this version is.
  const at = new Map(groups.flatMap((group) => group.items).map(({ docId, href }) => [docId, href]));
  at.set('walkthroughs/README', walkthroughs.href);

  const next = version === 'current';
  const mark = next ? 'Next' : minor(version);
  const listed = guide.flatMap((group) => group.items).map(({ docId }) => docId);
  const changed = new Set(frontMatter.changed.filter((id) => listed.includes(id)));
  const added = next ? [] : (whatsNew[mark] || []).filter(({ since }) => patch(since) <= patch(version));

  return (
    <div className="front">
      <header className="front__top">
        <div className="wide">
          <DocVersionBanner />
          <div className="front__version">
            <VersionMenu />
            <p>Docs come in one set per release, so they match the app you have.</p>
          </div>
          <h1>
            What are you <em>trying to do?</em>
          </h1>
          <Link className="ask" to={searchUrl}>
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M16.5 16.5 L21 21" />
            </svg>
            <span>Search the docs for {label}</span>
            <kbd>{searchKeys}</kbd>
          </Link>
        </div>
      </header>

      <div className="wide front__body">
        <section aria-labelledby="start">
          <p className="hand">new here?</p>
          <Heading as="h2" id="start">
            Start with these three
          </Heading>
          <ul className="doors">
            {first.map(([id, title, body]) => (
              <li key={id}>
                <Link to={at.get(id)}>
                  <strong>{title}</strong>
                  <span>{body}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="jobs">
          <p className="hand">walkthroughs</p>
          <Heading as="h2" id="jobs">
            I want to…
          </Heading>
          <ul className="rows rows--two">
            {walkthroughs.items.map(({ docId, href, label }) => {
              const [title, body] = jobs[docId] || [label];
              return (
                <li key={docId}>
                  <Link to={href}>
                    <strong>{title}</strong>
                    <span>{body}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="guide">
          <p className="hand">the guide</p>
          <Heading as="h2" id="guide">
            Every part of the app
          </Heading>
          {changed.size > 0 && (
            <p>
              A page marked <b className="mark">{mark}</b>{' '}
              {next ? 'has changed since the newest release.' : 'changed in the release you’re reading about.'}
            </p>
          )}
          <div className="groups">
            {guide.map((group) => (
              <div key={group.label}>
                <h3>{group.label}</h3>
                <ul>
                  {group.items.map(({ docId, href, label }) => (
                    <li key={docId}>
                      <Link to={href}>{label}</Link>
                      {changed.has(docId) && <b className="mark">{mark}</b>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {added.length > 0 && (
          <section aria-labelledby="new">
            <p className="hand">new in {mark}</p>
            <Heading as="h2" id="new">
              What this release added
            </Heading>
            <ul className="rows rows--new">
              {added.map(({ title, body, page, since }) => {
                const [id, heading] = page.split('#');
                return (
                  <li key={title}>
                    <Link to={at.get(id) + (heading ? `#${heading}` : '')}>
                      <strong>{title}</strong>
                      <span>{withCode(body)}</span>
                      <small className="meta">{since}</small>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <p className="front__door">
          Looking for why it’s built the way it is? The plan, the decisions and the research have a
          place of their own. <Link to="/internals">Go to Internals</Link>
        </p>
      </div>
    </div>
  );
}
