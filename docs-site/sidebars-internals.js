// @ts-check

// Internals: the papers about building the app. Ids are the names scripts/internals.mjs gives
// the files, without the decisions' numbers. A new decision goes at the end of its list;
// src/plugins/sidebar-complete.js fails the build if one is missing.

/** @type {import('@docusaurus/plugin-content-docs').SidebarsConfig} */
const sidebars = {
  internalsSidebar: [
    { type: 'doc', id: 'index', label: 'Everything here' },
    { type: 'doc', id: 'plan', label: 'The plan' },
    { type: 'doc', id: 'releasing', label: 'Releasing' },
    {
      type: 'category',
      label: 'Decisions',
      collapsed: false,
      items: [
        { type: 'doc', id: 'decisions/wails-desktop-shell', label: '0001 Wails desktop shell' },
        { type: 'doc', id: 'decisions/system-git-cli', label: '0002 The system git' },
        { type: 'doc', id: 'decisions/svelte-canvas-graph', label: '0003 A canvas graph' },
        { type: 'doc', id: 'decisions/askpass-bridge', label: '0004 The askpass bridge' },
        { type: 'doc', id: 'decisions/local-state-and-external-changes', label: '0005 Local state' },
        { type: 'doc', id: 'decisions/docs-site', label: '0006 The docs site' },
        { type: 'doc', id: 'decisions/git-config-editing', label: '0007 Editing git config' },
        { type: 'doc', id: 'decisions/insights-from-repository-state', label: '0008 Reproducible insights' },
        { type: 'doc', id: 'decisions/branch-kinds', label: '0009 Branch kinds' },
        { type: 'doc', id: 'decisions/linux-first-class', label: '0010 Linux is first-class' },
        { type: 'doc', id: 'decisions/repository-settings-in-git-config', label: '0011 Repository settings in git config' },
        { type: 'doc', id: 'decisions/names-follow-gits-mailmap', label: "0012 Names follow git's mailmap" },
        { type: 'doc', id: 'decisions/trailers-read-once-and-kept', label: '0013 Trailers read once and kept' },
        { type: 'doc', id: 'decisions/how-a-trailer-is-read', label: '0014 How a trailer is read' },
        { type: 'doc', id: 'decisions/diffs-and-merges-read-the-code', label: '0015 Diffs and merges read the code' },
        { type: 'doc', id: 'decisions/wails-3', label: '0016 Wails 3' },
        { type: 'doc', id: 'decisions/ai-help-is-a-disclosure', label: '0017 AI help is a disclosure' },
      ],
    },
    {
      type: 'category',
      label: 'Research',
      items: [
        { type: 'doc', id: 'research/semantic-diff-merge', label: 'Semantic diff and merge' },
        { type: 'doc', id: 'research/gotreesitter-timing', label: 'gotreesitter timings' },
      ],
    },
  ],
};

module.exports = sidebars;
