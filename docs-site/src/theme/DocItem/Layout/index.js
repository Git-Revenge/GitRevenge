import React from 'react';
import clsx from 'clsx';
import { useWindowSize } from '@docusaurus/theme-common';
import { useNavbarMobileSidebar } from '@docusaurus/theme-common/internal';
import { useActivePlugin, useDoc } from '@docusaurus/plugin-content-docs/client';
import ContentVisibility from '@theme/ContentVisibility';
import DocBreadcrumbs from '@theme/DocBreadcrumbs';
import DocItemContent from '@theme/DocItem/Content';
import DocItemFooter from '@theme/DocItem/Footer';
import DocItemPaginator from '@theme/DocItem/Paginator';
import DocItemTOCMobile from '@theme/DocItem/TOC/Mobile';
import DocVersionBanner from '@theme/DocVersionBanner';
import TOC from '@theme/TOC';
import VersionMenu from '../../../components/VersionMenu';

// What a phone has in place of the menu beside the page: the version menu, and a button that
// opens the list of pages.
function PageBar() {
  const menu = useNavbarMobileSidebar();
  const { pluginId } = useActivePlugin({ failfast: true });
  return (
    <div className="page-bar">
      {pluginId === 'default' && <VersionMenu />}
      <button type="button" className="page-bar__pages" aria-expanded={menu.shown} onClick={menu.toggle}>
        Pages
      </button>
    </div>
  );
}

// A page of the docs: the article, and what's on it down the right. On a phone or a tablet
// the contents fold up above the article instead.
export default function DocItemLayout({ children }) {
  const { metadata, frontMatter, toc } = useDoc();
  const size = useWindowSize();
  const contents = !frontMatter.hide_table_of_contents && toc.length > 0;
  return (
    <div className={clsx('page', contents && 'page--contents')}>
      <div className="page__body">
        {size !== 'desktop' && <PageBar />}
        <ContentVisibility metadata={metadata} />
        <DocVersionBanner />
        <article>
          <DocBreadcrumbs />
          {contents && size !== 'desktop' && <DocItemTOCMobile />}
          <DocItemContent>{children}</DocItemContent>
          <DocItemFooter />
        </article>
        <DocItemPaginator />
      </div>
      {contents && size !== 'mobile' && (
        <nav className="contents" aria-labelledby="contents-title">
          <p className="meta" id="contents-title">
            On this page
          </p>
          <TOC
            toc={toc}
            minHeadingLevel={frontMatter.toc_min_heading_level}
            maxHeadingLevel={frontMatter.toc_max_heading_level}
          />
        </nav>
      )}
    </div>
  );
}
