import React from 'react';
import Link from '@docusaurus/Link';
import { useActiveDocContext, useActivePlugin } from '@docusaurus/plugin-content-docs/client';

// The first step in the trail: the front of the set of pages you're in, in your version. The
// logo already leads to the homepage.
export default function HomeBreadcrumbItem() {
  const { pluginId } = useActivePlugin({ failfast: true });
  const { activeVersion } = useActiveDocContext(pluginId);
  const front = activeVersion.docs.find((doc) => doc.id === activeVersion.mainDocId);
  return (
    <li className="breadcrumbs__item">
      <Link className="breadcrumbs__link" to={front.path}>
        {pluginId === 'internals' ? 'Internals' : 'Docs'}
      </Link>
    </li>
  );
}
