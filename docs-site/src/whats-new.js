// What each minor release added, for the front of its docs (#1435). A release's own docs
// can't change once it's tagged, so this is kept with the site. Add a minor release's when it's
// prepared (docs/RELEASING.md), and a patch's additions to the same list; a release that isn't
// here has no such section. "page" is a page's file in docs/, with a heading if it helps.
module.exports = {
  1.4: [
    {
      title: 'Skip commits in blame',
      body: 'Blame looks past the commits a project lists in `.git-blame-ignore-revs`, such as a formatter’s run.',
      page: 'guide/history#commits-blame-looks-past',
      since: '1.4.1',
    },
    {
      title: 'Jobs and services',
      body: 'A GitHub Actions workflow or a Compose file, drawn as boxes and what waits for what.',
      page: 'guide/history#jobs-and-services',
      since: '1.4.1',
    },
    {
      title: 'Data as a diagram',
      body: 'JSON, YAML and TOML files drawn as joined boxes, with what changed marked.',
      page: 'guide/history#data-files-as-diagrams',
      since: '1.4.0',
    },
    {
      title: 'Help marks',
      body: 'A small mark on the commits that say an AI tool helped write them, and a way to search and filter by it.',
      page: 'guide/help-marks',
      since: '1.4.0',
    },
    {
      title: 'From a terminal',
      body: '`gitrevenge .` opens the repository you’re in. `blame`, `log` and `show` go straight there.',
      page: 'guide/install#from-a-terminal',
      since: '1.4.0',
    },
  ],
};
