// @ts-check
const { existsSync, globSync } = require('node:fs');
const path = require('node:path');
const { internalsGlobs, internalsUrl, slug, sourceFile } = require('./src/places');
const risInk = require('./src/prism/ris-ink');
const parseFrontMatter = require('./src/front-matter');
const lastChanged = require('./src/remark/last-changed');
const repoLinks = require('./src/remark/repo-links');

// The released versions of the docs, newest first: every stable tag from v1.0.0 on, never a
// release candidate. scripts/versions.mjs makes them from the tags before every build
// (#1317). The newest is the default, at /docs/; main's docs are "Next", at /docs/next/.
// With none (a checkout without tags, or `npm start` before `npm run versions`), main's docs
// are at /docs/.
function releasedVersions() {
  try {
    return require('./versions.json');
  } catch {
    return [];
  }
}
const versions = releasedVersions();

// The newest release and every release's date, which the footer and the version menu show.
const newest = versions[0] || null;
const releaseDates = versions.length > 0 ? require('./versions-info.json').dates : {};

// The site is served at the root of gitrevenge.com (GitHub Pages, with static/CNAME naming
// the domain), so every build uses /. BASE_URL overrides it.
const baseUrl = process.env.BASE_URL || '/';

// Internals' pages used to be in the docs, in every version (#1432). Each of those addresses
// leads to the page's one copy now. GitHub Pages can't redirect, so the plugin makes a small
// page at each address that does.
const docs = path.join(__dirname, '..', 'docs');
const moved = globSync(internalsGlobs, { cwd: docs })
  .map((file) => file.split(path.sep).join('/'))
  .filter((file) => file.endsWith('.md'));
const docsRoots = ['/docs', ...(versions.length > 0 ? ['/docs/next'] : []), ...versions.map((v) => `/docs/${v}`)];
const redirects = moved.map((file) => ({
  from: docsRoots.map((at) => `${at}/${slug(file)}`),
  to: internalsUrl(file),
}));

const editDocs = 'https://github.com/Git-Revenge/GitRevenge/edit/main/docs';

/** @type {import('@docusaurus/types').Config} */
const config = {
  title: 'Git Revenge',
  tagline: 'A fast, local-only desktop git client for Windows, macOS and Linux, built for very large repositories.',
  favicon: 'img/favicon.svg',

  url: 'https://gitrevenge.com',
  baseUrl,

  organizationName: 'Git-Revenge',
  projectName: 'GitRevenge',
  trailingSlash: false,

  onBrokenLinks: 'throw',
  onBrokenAnchors: 'throw',
  markdown: {
    // Read .md files as CommonMark, not MDX: the docs are written for GitHub, and their
    // prose holds <kbd>, {…} and the like.
    format: 'detect',
    parseFrontMatter,
    hooks: {
      onBrokenMarkdownLinks: 'throw',
    },
  },

  headTags: [
    // What a phone shows for the site saved to its home screen.
    {
      tagName: 'link',
      attributes: { rel: 'apple-touch-icon', href: `${baseUrl}img/apple-touch-icon.png` },
    },
  ],

  customFields: { newest, releaseDates, year: new Date().getFullYear() },

  i18n: {
    defaultLocale: 'en',
    locales: ['en'],
  },

  plugins: [
    require.resolve('./src/plugins/sidebar-complete.js'),
    require.resolve('./src/plugins/front-pages.js'),
    require.resolve('./src/plugins/search-index.js'),
    // Internals, the papers about building the app: one copy, from main, which
    // scripts/internals.mjs makes from docs/.
    [
      '@docusaurus/plugin-content-docs',
      {
        id: 'internals',
        path: 'internals',
        routeBasePath: 'internals',
        sidebarPath: require.resolve('./sidebars-internals.js'),
        editUrl: ({ docPath }) => `${editDocs}/${sourceFile(docPath)}`,
        beforeDefaultRemarkPlugins: [repoLinks],
      },
    ],
    ['@docusaurus/plugin-client-redirects', { redirects }],
  ],

  presets: [
    [
      'classic',
      /** @type {import('@docusaurus/preset-classic').Options} */
      ({
        docs: {
          path: '../docs',
          // In every version. Internals has them.
          exclude: internalsGlobs,
          sidebarPath: require.resolve('./sidebars.js'),
          lastVersion: versions[0] || 'current',
          versions: {
            current: {
              label: 'Next',
              path: versions.length > 0 ? 'next' : '',
              banner: versions.length > 0 ? 'unreleased' : 'none',
            },
          },
          // A released version's docs are what its tag holds, so its pages can't be edited.
          // The newest release's lead to the same page on main, where a fix goes.
          editUrl: ({ version, docPath }) =>
            version === 'current' || (version === newest && existsSync(path.join(docs, docPath)))
              ? `${editDocs}/${docPath}`
              : undefined,
          beforeDefaultRemarkPlugins: [lastChanged, repoLinks],
        },
        // Turning the blog on needs package.json's css-select and domutils overrides looked at
        // first: its feeds use cheerio, which doesn't work with them.
        blog: false,
        theme: {
          customCss: require.resolve('./src/css/custom.css'),
        },
      }),
    ],
  ],

  themeConfig:
    /** @type {import('@docusaurus/preset-classic').ThemeConfig} */
    ({
      image: 'img/social-card.png',
      colorMode: {
        defaultMode: 'light',
        disableSwitch: false,
        respectPrefersColorScheme: true,
      },
      navbar: {
        title: 'Git Revenge',
        logo: {
          alt: 'Git Revenge',
          src: 'img/logo.svg',
        },
        items: [
          {
            type: 'docSidebar',
            sidebarId: 'mainSidebar',
            position: 'left',
            label: 'Docs',
          },
          {
            type: 'docSidebar',
            sidebarId: 'internalsSidebar',
            docsPluginId: 'internals',
            position: 'left',
            label: 'Internals',
          },
          {
            href: 'https://github.com/Git-Revenge/GitRevenge/releases',
            label: 'Releases',
            position: 'left',
          },
          { type: 'search', position: 'right' },
          {
            href: 'https://github.com/Git-Revenge/GitRevenge',
            position: 'right',
            className: 'header-github-link',
            'aria-label': 'GitHub repository',
          },
        ],
      },
      prism: {
        theme: risInk.light,
        darkTheme: risInk.dark,
        additionalLanguages: ['bash', 'json', 'go', 'powershell', 'ini', 'diff'],
      },
    }),
};

module.exports = config;
