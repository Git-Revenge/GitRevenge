import React from 'react';
import clsx from 'clsx';
import { useDoc, useDocsVersion } from '@docusaurus/plugin-content-docs/client';
import Link from '@docusaurus/Link';
import Heading from '@theme/Heading';
import MDXContent from '@theme/MDXContent';
import { shortDate } from '../../../components/dates';

// A decision's title, status and dates, from the front matter scripts/internals.mjs gives it,
// and the way out for a reader who wanted the guide.
function DecisionOpening({ decision }) {
  const { number, heading, status, date, amended, guide } = decision;
  return (
    <header className="decision">
      <Heading as="h1">
        {heading.split('`').map((part, i) => (i % 2 ? <code key={part}>{part}</code> : part))}
      </Heading>
      <div className="decision__facts">
        <span className="ref" data-pagefind-ignore>
          ✓ {status}
        </span>
        <span className="meta">
          {/* So a search for its number finds it first, and shows it (src/pages/search.js). */}
          <span data-pagefind-meta="adr" data-pagefind-weight="10">
            ADR {number}
          </span>{' '}
          · {shortDate(date)}
          {amended && ` · last amended ${shortDate(amended)}`}
        </span>
      </div>
      {guide.length > 0 && (
        <p className="note">
          <strong>Using the app?</strong> You want{' '}
          {guide.map(({ to, label }, i) => (
            <React.Fragment key={to}>
              {i > 0 && ' and '}
              <Link to={to}>{label}</Link>
            </React.Fragment>
          ))}
          . This page is why it works the way it does.
        </p>
      )}
    </header>
  );
}

// A page's words. Every page in docs/ has its title in the Markdown; only a decision's comes
// from here.
export default function DocItemContent({ children }) {
  const { frontMatter, contentTitle, metadata } = useDoc();
  const { pluginId } = useDocsVersion();
  return (
    <div className={clsx('theme-doc-markdown markdown', pluginId === 'default' && 'markdown--guide')}>
      {frontMatter.decision && <DecisionOpening decision={frontMatter.decision} />}
      {!frontMatter.decision && contentTitle === undefined && <Heading as="h1">{metadata.title}</Heading>}
      <MDXContent>{children}</MDXContent>
    </div>
  );
}
