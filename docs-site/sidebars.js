// @ts-check

// The docs in the order a newcomer reads them: install, a tour of the window, walkthroughs of
// common jobs, then the guide to each part of the app. The project's own papers (plan,
// releasing, decisions) come last, collapsed.
//
// Every page is listed by hand, under a short label, so the order is the one written here
// and never a file name's. src/plugins/sidebar-complete.js fails the build if a page under
// docs/ is missing from this file.

/** @type {import('@docusaurus/plugin-content-docs').SidebarsConfig} */
const sidebars = {
  mainSidebar: [
    { type: 'doc', id: 'guide/README', label: 'Introduction' },
    { type: 'doc', id: 'guide/install', label: 'Installing' },
    { type: 'doc', id: 'guide/tour', label: 'A tour of the window' },
    {
      type: 'category',
      label: 'Walkthroughs',
      link: { type: 'doc', id: 'walkthroughs/README' },
      items: [
        { type: 'doc', id: 'walkthroughs/first-commit', label: 'Stage and commit' },
        { type: 'doc', id: 'walkthroughs/tidy-a-branch', label: 'Tidy a branch' },
        { type: 'doc', id: 'walkthroughs/resolve-a-conflict', label: 'Resolve a conflict' },
        { type: 'doc', id: 'walkthroughs/undo-a-mistake', label: 'Undo a mistake' },
        { type: 'doc', id: 'walkthroughs/find-a-commit', label: 'Find a commit' },
        { type: 'doc', id: 'walkthroughs/find-what-broke', label: 'Find what broke it' },
        { type: 'doc', id: 'walkthroughs/one-person-two-names', label: 'One person, two names' },
        { type: 'doc', id: 'walkthroughs/read-the-changelog', label: 'Read the changelog down the history' },
        { type: 'doc', id: 'walkthroughs/several-repositories', label: 'Several repositories' },
        { type: 'doc', id: 'walkthroughs/busy-repository', label: 'A busy repository' },
      ],
    },
    {
      type: 'category',
      label: 'User guide',
      items: [
        { type: 'doc', id: 'guide/repositories', label: 'Repositories and tabs' },
        { type: 'doc', id: 'guide/big-repositories', label: 'Cloning a big repository' },
        { type: 'doc', id: 'guide/graph', label: 'The commit graph' },
        { type: 'doc', id: 'guide/searching-code', label: 'Searching the code' },
        { type: 'doc', id: 'guide/experimental-views', label: 'Experimental views' },
        { type: 'doc', id: 'guide/changes', label: 'Changes and commits' },
        { type: 'doc', id: 'guide/diffs', label: 'Reading a diff' },
        { type: 'doc', id: 'guide/ignoring', label: 'Ignoring files' },
        { type: 'doc', id: 'guide/branches', label: 'Branches, merges and rebases' },
        { type: 'doc', id: 'guide/conflicts', label: 'Resolving conflicts' },
        { type: 'doc', id: 'guide/branch-care', label: 'Branch care' },
        { type: 'doc', id: 'guide/patches', label: 'Patches' },
        { type: 'doc', id: 'guide/two-versions', label: 'Two versions of a branch' },
        { type: 'doc', id: 'guide/history', label: 'Previews and history' },
        { type: 'doc', id: 'guide/remotes', label: 'Remotes, LFS and submodules' },
        { type: 'doc', id: 'guide/git-config', label: 'Git config' },
        { type: 'doc', id: 'guide/people', label: 'People and the mailmap' },
        { type: 'doc', id: 'guide/smart-filters', label: 'Smart filters' },
        { type: 'doc', id: 'guide/help-marks', label: 'Help marks' },
        { type: 'doc', id: 'guide/insights', label: 'Insights' },
        { type: 'doc', id: 'guide/settings', label: 'Settings and shortcuts' },
      ],
    },
    {
      type: 'category',
      label: 'The project',
      collapsed: true,
      items: [
        { type: 'doc', id: 'PLAN', label: 'Plan' },
        { type: 'doc', id: 'RELEASING', label: 'Releasing' },
        { type: 'doc', id: 'privacy', label: 'Privacy policy' },
        {
          type: 'category',
          label: 'Design decisions',
          collapsed: true,
          items: [
            { type: 'doc', id: 'adr/wails-desktop-shell', label: 'ADR-0001 Wails desktop shell' },
            { type: 'doc', id: 'adr/system-git-cli', label: 'ADR-0002 The system git' },
            { type: 'doc', id: 'adr/svelte-canvas-graph', label: 'ADR-0003 A canvas graph' },
            { type: 'doc', id: 'adr/askpass-bridge', label: 'ADR-0004 The askpass bridge' },
            { type: 'doc', id: 'adr/local-state-and-external-changes', label: 'ADR-0005 Local state' },
            { type: 'doc', id: 'adr/docs-site', label: 'ADR-0006 The docs site' },
            { type: 'doc', id: 'adr/git-config-editing', label: 'ADR-0007 Editing git config' },
            { type: 'doc', id: 'adr/insights-from-repository-state', label: 'ADR-0008 Reproducible insights' },
            { type: 'doc', id: 'adr/branch-kinds', label: 'ADR-0009 Branch kinds' },
            { type: 'doc', id: 'adr/linux-first-class', label: 'ADR-0010 Linux is first-class' },
            { type: 'doc', id: 'adr/repository-settings-in-git-config', label: 'ADR-0011 Repository settings in git config' },
            { type: 'doc', id: 'adr/names-follow-gits-mailmap', label: "ADR-0012 Names follow git's mailmap" },
            { type: 'doc', id: 'adr/trailers-read-once-and-kept', label: 'ADR-0013 Trailers read once and kept' },
            { type: 'doc', id: 'adr/how-a-trailer-is-read', label: 'ADR-0014 How a trailer is read' },
            { type: 'doc', id: 'adr/diffs-and-merges-read-the-code', label: 'ADR-0015 Diffs and merges read the code' },
            { type: 'doc', id: 'adr/wails-3', label: 'ADR-0016 Wails 3' },
            { type: 'doc', id: 'adr/ai-help-is-a-disclosure', label: 'ADR-0017 AI help is a disclosure' },
          ],
        },
        {
          type: 'category',
          label: 'Research',
          collapsed: true,
          items: [
            { type: 'doc', id: 'research/semantic-diff-merge', label: 'Semantic diff and merge' },
            { type: 'doc', id: 'research/gotreesitter-timing', label: 'gotreesitter timings' },
          ],
        },
      ],
    },
  ],
};

module.exports = sidebars;
