import React, { useState } from 'react';
import Link from '@docusaurus/Link';
import { useDoc } from '@docusaurus/plugin-content-docs/client';
import Heading from '@theme/Heading';
import { shortDate } from './dates';

// The front of Internals (#1435). The decisions and the research come from the page's front
// matter, which scripts/internals.mjs makes from the files, so a new one shows by itself.

const main = 'https://github.com/Git-Revenge/GitRevenge/blob/main';
const papers = [
  ['/internals/plan', 'The plan', 'What it’s for, what it will never do, and how fast it has to be.'],
  [`${main}/CONTRIBUTING.md`, 'Contributing', 'Build it, test it, and open a pull request.'],
  ['/internals/releasing', 'Releasing', 'Tags, signing, winget, and the package repositories.'],
  [`${main}/CHANGELOG.md`, 'Changelog', 'Every change a person could notice, by release.'],
];

export default function InternalsHome() {
  const { decisions, research } = useDoc().frontMatter;
  const [area, setArea] = useState('All');
  const areas = ['All', ...new Set(decisions.map((decision) => decision.area))];
  const shown = decisions.filter((decision) => area === 'All' || decision.area === area);
  return (
    <div className="front front--internals">
      <header className="front__top">
        <div className="wide">
          <p className="hand">for people building it</p>
          <h1>
            Why it’s built <em>this way.</em>
          </h1>
          <p className="front__lede">
            The plan, every decision with its reasons, the research behind them, and how a release
            goes out. You need none of it to use the app: <Link to="/docs">the docs</Link> are for
            that.
          </p>
          <p className="meta">One copy, always current · each paper carries its own dates</p>
        </div>
      </header>

      <div className="wide front__body">
        <section aria-labelledby="papers">
          <Heading as="h2" id="papers">
            Start here
          </Heading>
          <ul className="doors">
            {papers.map(([to, title, body]) => (
              <li key={to}>
                <Link to={to}>
                  <strong>{title}</strong>
                  <span>{body}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="log">
          <div className="front__log">
            <div>
              <p className="hand">{decisions.length} so far</p>
              <Heading as="h2" id="log">
                The decision log
              </Heading>
            </div>
            <div className="chips" role="group" aria-label="Show decisions about">
              {areas.map((name) => (
                <button key={name} type="button" aria-pressed={name === area} onClick={() => setArea(name)}>
                  {name}
                </button>
              ))}
            </div>
          </div>
          <p className="meta" role="status">
            {area === 'All' ? 'Newest first' : `${shown.length} of ${decisions.length} · ${area}`}
          </p>
          <ol className="log">
            {shown.map(({ to, number, heading, status, date, amended, area: about }) => (
              <li key={number}>
                <Link to={to}>
                  <span className="meta">ADR {number}</span>
                  <span className="log__title">
                    <strong>{heading.replaceAll('`', '')}</strong>
                    {(status !== 'Accepted' || amended) && (
                      <span>
                        {[status !== 'Accepted' && status, amended && `Last amended ${shortDate(amended)}`]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                  </span>
                  <span className="ref">{about}</span>
                  <span className="meta">{shortDate(date)}</span>
                </Link>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="research">
          <Heading as="h2" id="research">
            Research
          </Heading>
          <p>Measured or read before a decision, and kept so the numbers can be checked.</p>
          <ul className="rows">
            {research.map(({ to, title, body }) => (
              <li key={to}>
                <Link to={to}>
                  <strong>{title}</strong>
                  <span>{body}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
