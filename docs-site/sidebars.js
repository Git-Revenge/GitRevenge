// @ts-check

// The user docs, in the order a newcomer reads them: install, a tour of the window,
// walkthroughs of common jobs, then the guide, grouped by what you're doing. The papers about
// building the app are in sidebars-internals.js.
//
// Every page is listed by hand, under a short label, so the order is the one written here
// and never a file name's. src/plugins/sidebar-complete.js fails the build if a page under
// docs/ is missing from both files.
//
// Released versions use this menu too, without the pages they don't have:
// scripts/versions.mjs makes theirs from it.

/** @type {import('@docusaurus/plugin-content-docs').SidebarsConfig} */
const sidebars = {
  mainSidebar: [
    {
      type: 'category',
      label: 'Start',
      collapsed: false,
      items: [
        { type: 'doc', id: 'README', label: 'What are you trying to do?' },
        { type: 'doc', id: 'guide/README', label: 'Introduction' },
        { type: 'doc', id: 'guide/install', label: 'Installing' },
        { type: 'doc', id: 'guide/tour', label: 'A tour of the window' },
      ],
    },
    {
      type: 'category',
      label: 'Walkthroughs',
      link: { type: 'doc', id: 'walkthroughs/README' },
      items: [
        { type: 'doc', id: 'walkthroughs/first-commit', label: 'Commit part of a file' },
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
      label: 'Your repositories',
      items: [
        { type: 'doc', id: 'guide/repositories', label: 'Repositories and tabs' },
        { type: 'doc', id: 'guide/big-repositories', label: 'Cloning a big repository' },
        { type: 'doc', id: 'guide/remotes', label: 'Remotes, LFS and submodules' },
        { type: 'doc', id: 'guide/branch-care', label: 'Branch care' },
      ],
    },
    {
      type: 'category',
      label: 'Reading the history',
      items: [
        { type: 'doc', id: 'guide/graph', label: 'The commit graph' },
        { type: 'doc', id: 'guide/diffs', label: 'Reading a diff' },
        { type: 'doc', id: 'guide/history', label: 'Previews and history' },
        { type: 'doc', id: 'guide/searching-code', label: 'Searching the code' },
        { type: 'doc', id: 'guide/smart-filters', label: 'Smart filters' },
        { type: 'doc', id: 'guide/help-marks', label: 'Help marks' },
        { type: 'doc', id: 'guide/people', label: 'People and the mailmap' },
        { type: 'doc', id: 'guide/insights', label: 'Insights' },
        { type: 'doc', id: 'guide/experimental-views', label: 'Experimental views' },
      ],
    },
    {
      type: 'category',
      label: 'Changing it',
      items: [
        { type: 'doc', id: 'guide/changes', label: 'Changes and commits' },
        { type: 'doc', id: 'guide/branches', label: 'Branches, merges and rebases' },
        { type: 'doc', id: 'guide/conflicts', label: 'Resolving conflicts' },
        { type: 'doc', id: 'guide/two-versions', label: 'Two versions of a branch' },
        { type: 'doc', id: 'guide/patches', label: 'Patches' },
        { type: 'doc', id: 'guide/ignoring', label: 'Ignoring files' },
      ],
    },
    {
      type: 'category',
      label: 'Looking things up',
      items: [
        { type: 'doc', id: 'guide/shortcuts', label: 'Keyboard shortcuts' },
        // By the page's own title: up to 1.4.1 it's Settings and shortcuts.
        { type: 'doc', id: 'guide/settings' },
        { type: 'doc', id: 'guide/git-config', label: 'Git config' },
        { type: 'doc', id: 'guide/command-line', label: 'The gitrevenge command' },
        { type: 'doc', id: 'privacy', label: 'Privacy policy' },
      ],
    },
  ],
};

module.exports = sidebars;
