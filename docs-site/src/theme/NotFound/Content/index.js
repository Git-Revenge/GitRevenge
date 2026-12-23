import React from 'react';
import Link from '@docusaurus/Link';
import { PageMetadata } from '@docusaurus/theme-common';

// The page for a URL that leads nowhere, in place of Docusaurus's, which asks the reader to
// tell the site's owner. It offers the places people were most likely looking for. It sets its
// own title, since a missing page under /docs is drawn by the docs layout, which gives it none.
const places = [
  { title: 'Get started', desc: 'Install Git Revenge and take the tour.', to: '/docs/guide/install' },
  { title: 'Walkthroughs', desc: 'Commit, rebase, resolve and undo, step by step.', to: '/docs/walkthroughs' },
  { title: 'Settings and shortcuts', desc: 'Every setting, and every key.', to: '/docs/guide/settings' },
];

export default function NotFoundContent() {
  return (
    <main className="lost">
      <PageMetadata title="Page not found" />
      <p className="meta">Page not found</p>
      <h1>
        Nothing at this ref. <em>Maybe it was rebased.</em>
      </h1>
      <p>
        There is no page at this address. It may have moved when the docs were reorganised; one of
        these is probably what you were after, or you can <Link to="/search">search for it</Link>.
      </p>
      <ul>
        {places.map(({ title, desc, to }) => (
          <li key={to}>
            <Link to={to}>
              <strong>{title}</strong>
              {desc}
            </Link>
          </li>
        ))}
      </ul>
      <p>
        Followed a link here from these docs?{' '}
        <Link to="https://github.com/Git-Revenge/GitRevenge/issues/new?title=Broken+link+on+the+docs+site">
          Say which one
        </Link>
        , and it will be fixed.
      </p>
    </main>
  );
}
