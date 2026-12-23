import React from 'react';
import Link from '@docusaurus/Link';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';

const source = 'https://github.com/Git-Revenge/GitRevenge';
const groups = [
  ['Use it', [['Docs', '/docs/guide'], ['Walkthroughs', '/docs/walkthroughs'], ['Releases', `${source}/releases`]]],
  ['Build it', [['Internals', '/internals/plan'], ['Source', source], ['Issues', `${source}/issues`]]],
  [
    'Trust it',
    [
      ['Privacy', '/docs/privacy'],
      ['Security', `${source}/security/policy`],
      ['Sponsor', 'https://github.com/sponsors/risadams'],
    ],
  ],
];

export default function Footer() {
  const { newest, year } = useDocusaurusContext().siteConfig.customFields;
  return (
    <footer className="foot">
      <div className="wide">
        <div className="foot__groups">
          {groups.map(([title, links]) => (
            <nav key={title} aria-label={title}>
              <h2>{title}</h2>
              <ul>
                {links.map(([label, to]) => (
                  <li key={label}>
                    <Link to={to}>{label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
          <div>
            <p className="foot__name">Ris</p>
            <p>Git Revenge is an independent project, and it’s free to use.</p>
          </div>
        </div>
        <p className="meta">
          © {year} Ris Adams · Apache-2.0{newest && ` · v${newest}`}
        </p>
      </div>
    </footer>
  );
}
