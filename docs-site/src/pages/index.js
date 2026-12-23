import React, { useEffect, useState } from 'react';
import clsx from 'clsx';
import Link from '@docusaurus/Link';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import Layout from '@theme/Layout';
import ThemedImage from '@theme/ThemedImage';
import Recording from '../components/Recording';

// The homepage is drawn as a history (#1434): the trunk runs down the left, each section is a
// commit, and three of them are branches that leave it and come back. It reads newest first,
// as the app's graph does, down to the first commit, which is installing it.
//
// Everything it says is a claim the app has to keep, so change the words here only when the
// app changes.

// Screenshots live with the docs (docs/img/), in a light and a dark version; see
// scripts/screenshots.mjs.
const shot = (name) => ({
  light: require(`../../../docs/img/${name}-light.webp`).default,
  dark: require(`../../../docs/img/${name}-dark.webp`).default,
});

const RELEASES = 'https://github.com/Git-Revenge/GitRevenge/releases/latest';

const systems = {
  Windows: {
    code: 'winget install GitRevenge.GitRevenge',
    note: 'Signed installer · under 20 MB · or a portable zip',
  },
  macOS: {
    code: 'brew install --cask git-revenge/tap/gitrevenge',
    note: 'Signed and notarized · under 20 MB · macOS 13 or newer',
  },
  Linux: {
    code: 'sudo apt install gitrevenge\nsudo dnf install gitrevenge',
    note: 'Signed repositories · add one once, then update as usual',
  },
};

const trades = [
  ['A subscription for private repositories, or for the “pro” features', 'Free, for everything'],
  ['An account before you can open a repository', 'No account, ever'],
  ['Usage analytics, on unless you find the switch', 'No telemetry to switch off'],
  ['A bundled git with settings of its own', 'The git you already use'],
  ['A long wait on a big monorepo', 'A first screen in under a second'],
  ['An assistant that sends your code somewhere', 'No AI'],
];

const jobs = [
  {
    name: 'rebase',
    title: 'Tidy a branch',
    body: 'Drop, squash and fold in fixups, and see the result before you run it.',
    alt: 'An interactive rebase: dropping a commit, marking a fixup and a squash, then running it',
    to: '/docs/walkthroughs/tidy-a-branch',
  },
  {
    name: 'conflict',
    title: 'Resolve a conflict',
    body: 'Pick a side for each place, or type the answer.',
    alt: 'The conflict tool, choosing a side for each conflicting place',
    to: '/docs/walkthroughs/resolve-a-conflict',
  },
  {
    name: 'undo',
    title: 'Undo a mistake',
    body: 'Merged the wrong branch? Ctrl+Z puts it back.',
    alt: 'Merging a branch, then undoing the merge',
    to: '/docs/walkthroughs/undo-a-mistake',
  },
  {
    name: 'stage-and-commit',
    title: 'Commit part of a file',
    body: 'Stage a hunk or a few lines, write a message, Ctrl+Enter.',
    alt: 'Staging part of a file and committing it',
    to: '/docs/walkthroughs/first-commit',
  },
  {
    name: 'search',
    title: 'Find a commit',
    body: 'By message, author, SHA or trailer, through the whole history.',
    alt: 'Searching the history, then stepping through the matches',
    to: '/docs/walkthroughs/find-a-commit',
  },
  {
    name: 'bisect',
    title: 'Find what broke it',
    body: 'Answer Good or Bad as it halves the range, down to one commit.',
    alt: 'A bisect halving the range of commits until one is left',
    to: '/docs/walkthroughs/find-what-broke',
  },
];

const features = [
  {
    label: 'read the history',
    colour: 'teal',
    items: [
      ['A graph you can read', 'A line for each day, your main branch as the spine, and a ruler that shows where everything is.', 'graph'],
      ['Search the code and its past', 'Find a text now or at any commit, and the commits that brought it in or took it out.', 'searching-code'],
      ['Diffs that read the code', 'In 47 languages, a change is told apart from formatting, renames and moved code.', 'diffs'],
      ['Previews, not only diffs', 'Markdown, images, CSV, JSON, Mermaid, PDF and more, rendered.', 'history'],
      ['Smart filters', 'Filter the graph by the trailers you already write, such as Reviewed-by and Closes.', 'smart-filters'],
      ['Insights', 'What shipped, what’s stuck and where the hotspots are, from the repository alone.', 'insights'],
    ],
  },
  {
    label: 'change it',
    colour: 'rose',
    items: [
      ['Everyday git', 'Stage files, hunks or single lines. Commit, amend, stash, branch, tag, merge and revert.', 'changes'],
      ['Rebase, seen first', 'An interactive rebase editor that shows the branch as it will be.', 'branches'],
      ['Conflicts, built round the result', 'Suggests where both sides’ edits combine. No conflict markers.', 'conflicts'],
      ['What a rebase did', 'See what became of each commit before you force-push it.', 'two-versions'],
      ['Patches, previewed', 'Drop a series on the window and see what fits before git changes anything.', 'patches'],
    ],
  },
  {
    label: 'look after it',
    colour: 'plum',
    items: [
      ['Branch care', 'Merged branches clean themselves up after a pull. Stacks restack in one click.', 'branch-care'],
      ['Many repositories', 'Tabs that come back, and groups you fetch or pull from one dashboard.', 'repositories'],
      ['Big repositories, in part', 'Clone part of the history, one branch, or some folders.', 'big-repositories'],
      ['Editors for git’s own files', 'Ignore rules, git config and the mailmap, with a backup on every config save.', 'git-config'],
      ['Keyboard first, when you want', 'One palette holds every command, and you can change the shortcuts.', 'settings'],
    ],
  },
];

// A section of the page, and the piece of the graph beside it. A lane is a branch in that
// colour; without one it's a commit on the trunk.
function Commit({ lane, node, tip, root, className, children, ...rest }) {
  return (
    <section className={clsx('commit', lane && `commit--${lane}`, className)} {...rest}>
      <div className={clsx('rail', tip && 'rail--tip', root && 'rail--root')} aria-hidden="true">
        {lane && (
          <>
            <svg className="rail__fork" viewBox="0 0 52 64">
              <path d="M2 0 C2 36 50 28 50 64" />
            </svg>
            <i className="rail__lane" />
            <svg className="rail__merge" viewBox="0 0 52 64">
              <path d="M50 0 C50 36 2 28 2 64" />
            </svg>
          </>
        )}
        <i className={clsx('node', node && `node--${node}`)} />
      </div>
      <div className="commit__body">{children}</div>
    </section>
  );
}

function Title({ note, children }) {
  return (
    <>
      <p className="hand">{note}</p>
      <h2 className="title">{children}</h2>
    </>
  );
}

function Button({ to, ghost, children }) {
  return (
    <Link className={clsx('btn', ghost && 'btn--ghost')} to={to}>
      {children}
      {!ghost && (
        <span className="btn__arrow" aria-hidden="true">
          →
        </span>
      )}
    </Link>
  );
}

// The command for the visitor's own system, with the other two a press away. The page is made
// without knowing which that is, so it starts on Windows and changes once it's running.
function Install() {
  const [system, setSystem] = useState('Windows');
  useEffect(() => {
    const agent = navigator.userAgent;
    if (/Mac|iPhone|iPad/.test(agent)) {
      setSystem('macOS');
    } else if (/Linux|X11/.test(agent) && !/Android/.test(agent)) {
      setSystem('Linux');
    }
  }, []);
  return (
    <div className="get">
      <div className="term">
        <div className="term__tabs" role="group" aria-label="Your system">
          {Object.keys(systems).map((name) => (
            <button key={name} type="button" aria-pressed={name === system} onClick={() => setSystem(name)}>
              {name}
            </button>
          ))}
        </div>
        <pre tabIndex={0}>{systems[system].code}</pre>
      </div>
      <p className="meta">{systems[system].note}</p>
    </div>
  );
}

function Hero() {
  const { newest } = useDocusaurusContext().siteConfig.customFields;
  return (
    <Commit tip className="commit--hero">
      <p className="refs">
        <span className="ref ref--head">main</span>
        {newest && <span className="ref ref--sepia">v{newest}</span>}
        <span className="hand">you’re here</span>
      </p>
      <h1 className="headline">
        The git client that <em>leaves you alone.</em>
      </h1>
      <div className="two">
        <div>
          <p className="lede">
            It costs nothing, never asks you to sign in, and stays quick on repositories with a
            million commits. It runs on your computer, with the git you already have.
          </p>
          <p className="btns">
            <Button to={RELEASES}>Download</Button>
            <Button to="/docs/guide" ghost>
              Read the docs
            </Button>
          </p>
        </div>
        <Install />
      </div>
    </Commit>
  );
}

function Window() {
  return (
    <Commit node="dot" className="commit--window">
      <ThemedImage
        className="shot"
        width="2560"
        height="1600"
        loading="lazy"
        alt="Git Revenge showing a project’s history: the sidebar of branches, the commit graph, and two changed files ready to commit"
        sources={shot('repository')}
      />
      <p className="under">
        This is Tidewater, a made-up project you can build yourself and practise on.{' '}
        <Link to="/docs/guide/tour">Take the tour of the window</Link>
      </p>
    </Commit>
  );
}

function Why() {
  return (
    <Commit lane="teal">
      <Title note="why this one">
        Most git clients are good at git. The trouble is <em>what comes with them.</em>
      </Title>
      <div className="two two--below">
        <div className="term">
          <p className="term__name">what you may be used to → Git Revenge</p>
          <ul className="diff">
            {trades.map(([theirs, ours]) => (
              <React.Fragment key={ours}>
                <li className="diff__del">
                  <span>{theirs}</span>
                </li>
                <li className="diff__add">
                  <span>{ours}</span>
                </li>
              </React.Fragment>
            ))}
          </ul>
        </div>
        <div className="reasons">
          <h3>One request, and you can switch it off</h3>
          <p>
            At startup the app asks GitHub whether a newer release exists. That’s all it sends on
            its own. <Link to="/docs/privacy">Privacy, in full</Link>
          </p>
          <h3>It’s your git, not a copy of it</h3>
          <p>
            Your config, hooks, aliases, signing keys and SSH agent all work as they do in a
            terminal. Commit in a terminal and the app shows it within a second.
          </p>
          <h3>It tells you first, and lets you take it back</h3>
          <p>
            A merge or rebase says which files will conflict before it runs. Commits, merges,
            rebases, resets and pulls can be undone with one key.
          </p>
        </div>
      </div>
    </Commit>
  );
}

function Jobs() {
  const [picked, setPicked] = useState(jobs[0]);
  return (
    <Commit lane="plum">
      <Title note="see it work">
        The hard parts of git, <em>made visible.</em>
      </Title>
      <div className="jobs">
        <ul className="jobs__list" aria-label="Pick a job to watch">
          {jobs.map((job) => (
            <li key={job.name}>
              <button type="button" aria-pressed={job === picked} onClick={() => setPicked(job)}>
                <strong>{job.title}</strong>
                <span>{job.body}</span>
              </button>
            </li>
          ))}
        </ul>
        <Recording key={picked.name} sources={shot(picked.name)} alt={picked.alt}>
          <Link to={picked.to}>Follow it: {picked.title.toLowerCase()}</Link>
        </Recording>
      </div>
    </Commit>
  );
}

function Speed() {
  return (
    <Commit node="dot" className="commit--speed">
      <div className="speed">
        <h2>
          1.5 million commits. <em>Under half a second.</em>
        </h2>
        <p>
          That’s the Linux kernel, and the time to its first screen. The graph reads history just
          ahead of where you’re looking instead of all of it, so scrolling stays smooth all the
          way down.
        </p>
      </div>
    </Commit>
  );
}

function Features() {
  return (
    <Commit lane="sepia">
      <Title note="what’s in it">
        All of git, <em>none of the waiting.</em>
      </Title>
      <div className="features">
        {features.map(({ label, colour, items }) => (
          <div key={label}>
            <h3 className={`ref ref--${colour}`}>{label}</h3>
            <ul>
              {items.map(([title, body, page]) => (
                <li key={title}>
                  <Link to={`/docs/guide/${page}`}>
                    <strong>{title}</strong>
                    <span>{body}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Commit>
  );
}

function Not() {
  return (
    <Commit>
      <div className="two">
        <div>
          <Title note="to be fair">What it doesn’t do</Title>
        </div>
        <div className="reasons">
          <p>
            Git Revenge knows git, and nothing about the site your repository is hosted on. It
            won’t open pull requests, show review comments or move a ticket.{' '}
            <Link to="/docs/guide/settings#links">Smart links</Link> turn a ticket key in a commit
            message into a link, and that link opens in your browser.
          </p>
          <p>
            It also needs git 2.50 or newer on your machine, because it doesn’t bring its own. If
            you want pull requests inside your git client, or an assistant to write commit
            messages, another client will suit you better.
          </p>
        </div>
      </div>
    </Commit>
  );
}

function FirstCommit() {
  return (
    <Commit root node="full" id="get">
      <Title note="two minutes">
        Every history has <em>a first commit.</em>
      </Title>
      <div className="systems" tabIndex={0} role="region" aria-label="Installing on each system">
        <table>
          <thead>
            <tr>
              <th scope="col">System</th>
              <th scope="col">What you need</th>
              <th scope="col">Get it, and keep it up to date</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Windows</th>
              <td>Windows 10 or 11, git 2.50</td>
              <td>
                <code>winget install GitRevenge.GitRevenge</code>
              </td>
            </tr>
            <tr>
              <th scope="row">macOS</th>
              <td>macOS 13 (Ventura) or newer, git 2.50</td>
              <td>
                <code>brew install --cask git-revenge/tap/gitrevenge</code>
              </td>
            </tr>
            <tr>
              <th scope="row">Linux</th>
              <td>Ubuntu 24.04 or RHEL 10, or newer, git 2.50</td>
              <td>
                <code>sudo apt install gitrevenge</code> or <code>sudo dnf install gitrevenge</code>,
                once you’ve <Link to="/docs/guide/install#linux">added the repository</Link>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="btns">
        <Button to={RELEASES}>Download</Button>
        <Button to="/docs/guide/install" ghost>
          Installing, in full
        </Button>
      </p>
    </Commit>
  );
}

export default function Home() {
  const { siteConfig } = useDocusaurusContext();
  return (
    <Layout title="A free, private git client" description={siteConfig.tagline}>
      <main className="home">
        <div className="wide">
          <Hero />
          <Window />
          <Why />
          <Jobs />
          <Speed />
          <Features />
          <Not />
          <FirstCommit />
        </div>
      </main>
    </Layout>
  );
}
