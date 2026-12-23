// @ts-check
const { globSync } = require('node:fs');
const path = require('node:path');
const { internalsGlobs, internalsUrl, slug, sourceFile } = require('./src/places');
const risInk = require('./src/prism/ris-ink');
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

// The newest release, which the footer shows.
const version = versions.length > 0 ? `v${versions[0]}` : 'dev';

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
const redirects = [
  { from: '/internals', to: internalsUrl('PLAN.md') },
  ...moved.map((file) => ({ from: docsRoots.map((at) => `${at}/${slug(file)}`), to: internalsUrl(file) })),
];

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

  i18n: {
    defaultLocale: 'en',
    locales: ['en'],
  },

  plugins: [
    require.resolve('./src/plugins/sidebar-complete.js'),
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
          // Only Next can be edited: a released version's docs are what its tag holds.
          editUrl: ({ version, docPath }) =>
            version === 'current' ? `${editDocs}/${docPath}` : undefined,
          beforeDefaultRemarkPlugins: [repoLinks],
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
          {
            type: 'docsVersionDropdown',
            position: 'right',
            className: 'navbar-version-dropdown',
          },
          {
            href: 'https://github.com/sponsors/risadams',
            label: 'Sponsor',
            position: 'right',
            className: 'header-sponsor-link',
          },
          {
            href: 'https://github.com/Git-Revenge/GitRevenge',
            position: 'right',
            className: 'header-github-link',
            'aria-label': 'GitHub repository',
          },
        ],
      },
      footer: {
        style: 'dark',
        links: [],
        copyright: `
          <div class="footer-bar">
            <div class="footer-bar__brand">
              <svg viewBox="0 0 64 64" width="20" height="20" aria-hidden="true">
                <path d="M11 8 H18 V58 H11 Z" fill="#5ba3b8"></path>
                <path d="M18 11 C28 6 39 16 56 10 V39 C39 45 28 35 18 41 Z" fill="#e24a8a"></path>
              </svg>
              <span><em>Git Revenge</em>, a git client</span>
            </div>
            <nav class="footer-bar__links" aria-label="Footer navigation">
              <a href="https://github.com/Git-Revenge/GitRevenge">GitHub</a>
              <a href="https://github.com/Git-Revenge/GitRevenge/releases">Releases</a>
              <a href="https://github.com/Git-Revenge/GitRevenge/issues">Issues</a>
              <a href="https://github.com/Git-Revenge/GitRevenge/security/policy">Security</a>
              <a href="${baseUrl}docs/privacy">Privacy</a>
              <a href="https://github.com/sponsors/risadams">Sponsor</a>
            </nav>
            <div class="footer-bar__copy">© ${new Date().getFullYear()} Ris Adams · Apache-2.0 · ${version}</div>
          </div>
        `,
      },
      prism: {
        theme: risInk.light,
        darkTheme: risInk.dark,
        additionalLanguages: ['bash', 'json', 'go', 'powershell', 'ini', 'diff'],
      },
    }),
};

module.exports = config;
