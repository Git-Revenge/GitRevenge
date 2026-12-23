// A site plugin that makes the search's index (#1436) with Pagefind, from the pages a build has
// just written: one for each version of the docs, and one for Internals, so that a search reads
// the version it was asked about and nothing else. They go in pagefind/<version>/ and
// pagefind/internals/, and src/pages/search.js reads them in the browser. `npm start` makes no
// pages to read, so there's no search there.
const fs = require('fs/promises');
const path = require('path');

// Parts of a page that aren't its own words.
const leaveOut = ['.hash-link', 'button', '.last-changed', '.note'];
// Pagefind comes with interfaces of its own, which this site doesn't use.
const unused = /^pagefind-(?:highlight|(?:modular-|component-)?ui)\./;

module.exports = function searchIndex() {
  return {
    name: 'gitrevenge-search-index',
    // The search page loads its index by an address, which the build can't look into. It leaves
    // that alone in a browser's files, but warns about it in the ones it draws pages with.
    configureWebpack: (config, isServer) =>
      isServer ? { module: { parser: { javascript: { exprContextCritical: false } } } } : {},
    async postBuild({ outDir, plugins }) {
      // Pagefind can only be imported. Docusaurus's loader turns that into a require(), which
      // fails, in any file it takes for an ES module, and it goes by the words: a comment here
      // that reads like an import statement is enough.
      const pagefind = await import('pagefind');
      const check = ({ errors, ...rest }) => {
        if (errors.length > 0) {
          throw new Error(`Pagefind: ${errors.join('; ')}`);
        }
        return rest;
      };

      const sets = plugins
        .filter(({ name }) => name === 'docusaurus-plugin-content-docs')
        .flatMap(({ options, content }) =>
          content.loadedVersions.map(({ versionName, docs }) => ({
            name: options.id === 'internals' ? 'internals' : versionName,
            // The front pages are lists of the others.
            pages: docs
              .filter(({ id }) => id !== 'README' && id !== 'index')
              .map(({ permalink }) => permalink.replace(/\/$/, '')),
          })),
        );

      for (const { name, pages } of sets) {
        const { index } = check(
          await pagefind.createIndex({ rootSelector: 'article .markdown', excludeSelectors: leaveOut }),
        );
        for (const url of pages) {
          const content = await fs.readFile(path.join(outDir, `${url}.html`), 'utf8');
          check(await index.addHTMLFile({ url, content }));
        }
        const { files } = check(await index.getFiles());
        for (const file of files.filter((made) => !unused.test(made.path))) {
          const to = path.join(outDir, 'pagefind', name, file.path);
          await fs.mkdir(path.dirname(to), { recursive: true });
          await fs.writeFile(to, file.content);
        }
      }
      await pagefind.close();
    },
  };
};
