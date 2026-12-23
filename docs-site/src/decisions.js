// What a decision's file doesn't say about itself, for its page in Internals (#1433): the part
// of the app it's about, and the guide pages someone using the app would want instead. And
// what each research paper is, for the list at Internals' front (#1435). Keys are the file
// names in docs/adr/ and docs/research/. scripts/internals.mjs adds these to the pages it makes,
// and fails the build if one is missing here.
const pages = {
  'branch-care': 'Branch care',
  conflicts: 'Resolving conflicts',
  diffs: 'Reading a diff',
  'git-config': 'Git config',
  graph: 'The commit graph',
  'help-marks': 'Help marks',
  insights: 'Insights',
  install: 'Installing',
  people: 'People and the mailmap',
  remotes: 'Remotes, LFS and submodules',
  settings: 'Settings',
  'smart-filters': 'Smart filters',
};

const decisions = {
  '0001-wails-desktop-shell': { area: 'Platform', guide: ['install'] },
  '0002-system-git-cli': { area: 'Git', guide: ['install'] },
  '0003-svelte-canvas-graph': { area: 'Interface', guide: ['graph'] },
  '0004-askpass-bridge': { area: 'Git', guide: ['remotes'] },
  '0005-local-state-and-external-changes': { area: 'Platform', guide: ['settings'] },
  '0006-docs-site': { area: 'Docs', guide: [] },
  '0007-git-config-editing': { area: 'Git', guide: ['git-config'] },
  '0008-insights-from-repository-state': { area: 'History', guide: ['insights'] },
  '0009-branch-kinds': { area: 'Interface', guide: ['branch-care'] },
  '0010-linux-first-class': { area: 'Platform', guide: ['install'] },
  '0011-repository-settings-in-git-config': { area: 'Git', guide: ['settings', 'git-config'] },
  '0012-names-follow-gits-mailmap': { area: 'History', guide: ['people'] },
  '0013-trailers-read-once-and-kept': { area: 'History', guide: ['smart-filters'] },
  '0014-how-a-trailer-is-read': { area: 'History', guide: ['smart-filters'] },
  '0015-diffs-and-merges-read-the-code': { area: 'History', guide: ['diffs', 'conflicts'] },
  '0016-wails-3': { area: 'Platform', guide: ['install'] },
  '0017-ai-help-is-a-disclosure': { area: 'History', guide: ['help-marks'] },
};

const research = {
  'semantic-diff-merge': {
    title: 'Semantic diff and merge',
    body: 'What other tools do, git’s own building blocks, and the layers to build. Led to ADR 0015.',
  },
  'gotreesitter-timing': {
    title: 'gotreesitter timings',
    body: 'Is it fast, small and correct enough to parse every diff? Go, with four changes to how it’s used.',
  },
};

function aboutResearch(name) {
  if (!Object.hasOwn(research, name)) {
    throw new Error(`docs/research/${name}.md is new: say what it is in docs-site/src/decisions.js`);
  }
  return research[name];
}

// A decision's area and guide pages, with the pages' names and addresses.
function aboutDecision(name) {
  if (!Object.hasOwn(decisions, name)) {
    throw new Error(`docs/adr/${name}.md is new: add its area and guide pages to docs-site/src/decisions.js`);
  }
  const { area, guide } = decisions[name];
  return { area, guide: guide.map((page) => ({ to: `/docs/guide/${page}`, label: pages[page] })) };
}

module.exports = { aboutDecision, aboutResearch };
