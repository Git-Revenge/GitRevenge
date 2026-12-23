import { useEffect, useState } from 'react';
import { useActiveDocContext } from '@docusaurus/plugin-content-docs/client';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';

// The version a search from this page is about: the one being read, or the newest release.
export function useSearchVersion() {
  const { newest } = useDocusaurusContext().siteConfig.customFields;
  return useActiveDocContext(undefined).activeVersion?.name ?? newest ?? 'current';
}

// The search page's address for that version. What's typed goes after a #, which a browser
// never sends to the site.
export function useSearchUrl() {
  const { newest } = useDocusaurusContext().siteConfig.customFields;
  const version = useSearchVersion();
  return version === newest ? '/search' : `/search?docs=${version}`;
}

// The keys that open it, once the page knows which system it's on.
export function useSearchKeys() {
  const [keys, setKeys] = useState('Ctrl K');
  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.userAgent)) {
      setKeys('⌘K');
    }
  }, []);
  return keys;
}
