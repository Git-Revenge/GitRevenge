// A site plugin that answers at /docs/ as well as /docs, and the same for each version and
// Internals (#1435). The site's addresses have no slash at the end, and GitHub Pages serves
// /docs from docs.html. But docs/ is a folder too, and people type or have saved the address
// with the slash, which is a 404 unless the folder has an index.html. Its canonical address,
// for search engines, is still the one without.
const fs = require('fs');
const path = require('path');

module.exports = function frontPages() {
  return {
    name: 'gitrevenge-front-pages',
    async postBuild({ outDir, plugins }) {
      const sets = plugins.filter(({ name }) => name === 'docusaurus-plugin-content-docs');
      for (const { path: front } of sets.flatMap(({ content }) => content.loadedVersions)) {
        const page = path.join(outDir, `${front}.html`);
        fs.copyFileSync(page, path.join(outDir, front, 'index.html'));
      }
    },
  };
};
