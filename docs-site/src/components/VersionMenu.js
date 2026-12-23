import React, { useEffect, useId, useRef, useState } from 'react';
import Link from '@docusaurus/Link';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import {
  useActiveDocContext,
  useDocsPreferredVersion,
  useDocsVersion,
  useVersions,
} from '@docusaurus/plugin-content-docs/client';
import { shortDate } from './dates';

const minor = (name) => name.split('.').slice(0, 2).join('.');

// The menu of released versions, at the top of the docs' own menu (#1433). It opens on the
// newest patch of each minor release, since that's the one worth reading, and shows the rest
// when asked. Each entry leads to the page you're on, as that version has it.
export default function VersionMenu() {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const box = useRef(null);
  const button = useRef(null);
  const listId = useId();
  const current = useDocsVersion().version;
  const versions = useVersions(undefined);
  const { alternateDocVersions } = useActiveDocContext(undefined);
  const { savePreferredVersionName } = useDocsPreferredVersion(undefined);
  const { newest, releaseDates } = useDocusaurusContext().siteConfig.customFields;

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const outside = (event) => {
      if (!box.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    const escape = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  if (versions.length < 2) {
    return null;
  }

  const says = (name) => {
    if (name === 'current') {
      return 'not released yet';
    }
    return name === newest ? 'newest' : shortDate(releaseDates[name]);
  };
  // Newest first, so the first of each minor release is its newest patch.
  const shown = versions.filter(
    ({ name }, i) =>
      all || name === 'current' || name === current || versions.findIndex((v) => minor(v.name) === minor(name)) === i,
  );
  const hidden = versions.length - shown.length;
  const label = versions.find(({ name }) => name === current).label;

  return (
    <div className="ver" ref={box}>
      <button
        type="button"
        ref={button}
        aria-expanded={open}
        aria-controls={listId}
        aria-label={`Version ${label}, ${says(current)}. Pick another`}
        onClick={() => setOpen(!open)}
      >
        <span>{label}</span>
        <small>{says(current)}</small>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M2 4 L6 8 L10 4" />
        </svg>
      </button>
      <div className="ver__list" id={listId} hidden={!open}>
        <ul>
          {shown.map((version) => {
            const { name, docs, mainDocId } = version;
            const page = alternateDocVersions[name] ?? docs.find((doc) => doc.id === mainDocId);
            return (
              <li key={name}>
                <Link
                  to={page.path}
                  aria-current={name === current ? 'true' : undefined}
                  onClick={() => {
                    savePreferredVersionName(name);
                    setOpen(false);
                  }}
                >
                  {version.label}
                  <small>{says(name)}</small>
                </Link>
              </li>
            );
          })}
        </ul>
        {hidden > 0 && (
          <p>
            The newest patch of each release.{' '}
            <button type="button" className="as-link" onClick={() => setAll(true)}>
              Show {hidden} more
            </button>
          </p>
        )}
      </div>
    </div>
  );
}
