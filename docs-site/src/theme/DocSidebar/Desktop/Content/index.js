import React from 'react';
import Content from '@theme-original/DocSidebar/Desktop/Content';
import { useActivePlugin } from '@docusaurus/plugin-content-docs/client';
import VersionMenu from '../../../../components/VersionMenu';

// The docs' menu with the version menu above it. Internals has one copy, so none there.
export default function DocSidebarContent(props) {
  const { pluginId } = useActivePlugin({ failfast: true });
  return (
    <>
      {pluginId === 'default' && <VersionMenu />}
      <Content {...props} />
    </>
  );
}
