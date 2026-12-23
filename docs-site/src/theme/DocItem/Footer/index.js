import React from 'react';
import Link from '@docusaurus/Link';
import { useActivePlugin, useDoc } from '@docusaurus/plugin-content-docs/client';

// The way to mend a page. A released version's pages can't change, so its newest one leads to
// the page on main, and says where the fix will show.
export default function DocItemFooter() {
  const { editUrl } = useDoc().metadata;
  const { pluginId } = useActivePlugin({ failfast: true });
  if (!editUrl) {
    return null;
  }
  return (
    <footer className="mend">
      Something wrong or missing? <Link to={editUrl}>Edit this page</Link>.
      {pluginId === 'default' && ' A fix shows in Next first, then in the next release.'}
    </footer>
  );
}
