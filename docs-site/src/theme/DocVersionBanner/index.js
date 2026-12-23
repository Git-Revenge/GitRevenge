import React from 'react';
import Link from '@docusaurus/Link';
import {
  useActivePlugin,
  useDocsPreferredVersion,
  useDocsVersion,
  useDocVersionSuggestions,
} from '@docusaurus/plugin-content-docs/client';

// What to know when the page isn't the newest release's: which it is, and the way to the same
// page there. A page the newest release doesn't have leads to the front of its docs.
function Banner({ version, label }) {
  const { pluginId } = useActivePlugin({ failfast: true });
  const { savePreferredVersionName } = useDocsPreferredVersion(pluginId);
  const { latestDocSuggestion, latestVersionSuggestion: newest } = useDocVersionSuggestions(pluginId);
  const page = latestDocSuggestion ?? newest.docs.find((doc) => doc.id === newest.mainDocId);
  return (
    <aside className="note version-note" aria-label="About this version">
      <p>
        {version === 'current' ? (
          <>
            <strong>This is Next.</strong> It can describe things no release has yet.
          </>
        ) : (
          <>
            <strong>You’re reading the docs for {label}.</strong> They’re as they shipped with it.
          </>
        )}
      </p>
      <Link to={page.path} onClick={() => savePreferredVersionName(newest.name)}>
        {latestDocSuggestion ? 'Read this page' : 'Read the docs'} for {newest.label}
      </Link>
    </aside>
  );
}

export default function DocVersionBanner() {
  const { banner, version, label } = useDocsVersion();
  return banner ? <Banner version={version} label={label} /> : null;
}
