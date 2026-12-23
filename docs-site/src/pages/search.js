import React, { useEffect, useRef, useState } from 'react';
import Head from '@docusaurus/Head';
import Link from '@docusaurus/Link';
import useBaseUrl from '@docusaurus/useBaseUrl';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import { useVersions } from '@docusaurus/plugin-content-docs/client';
import Layout from '@theme/Layout';

// The search (#1436): the docs for one version, and Internals beside them, in the browser. The
// indexes are made by src/plugins/search-index.js.

const page = 8;

// One index, loaded the first time it's searched.
const loaded = {};
function load(url) {
  loaded[url] ??= import(/* webpackIgnore: true */ `${url}/pagefind.js`).catch((error) => {
    delete loaded[url];
    throw error;
  });
  return loaded[url];
}

// The results for some words: null while they're on their way, false if they can't be had.
function useResults(set, words) {
  const url = useBaseUrl(`/pagefind/${set}`);
  const [found, setFound] = useState(null);
  const [shown, setShown] = useState(page);

  useEffect(() => setShown(page), [url, words]);

  useEffect(() => {
    let wanted = true;
    if (words) {
      load(url)
        .then((index) => index.search(words))
        .then(async ({ results }) => {
          const hits = await Promise.all(results.slice(0, shown).map((result) => result.data()));
          if (wanted) {
            setFound({ total: results.length, hits });
          }
        })
        .catch(() => wanted && setFound(false));
    } else {
      setFound(null);
    }
    return () => {
      wanted = false;
    };
  }, [url, words, shown]);

  return { found, more: () => setShown(shown + page) };
}

function Hit({ hit }) {
  // The headings the words are under, besides the page's own title.
  const parts = hit.sub_results.filter(({ url }) => url.includes('#')).slice(0, 3);
  return (
    <li>
      <Link className="hit" to={hit.url}>
        <strong>
          {hit.meta.adr && `${hit.meta.adr}: `}
          {hit.meta.title}
        </strong>
        {/* The page's own words, already escaped by Pagefind, with the matches in <mark>. */}
        <span dangerouslySetInnerHTML={{ __html: hit.excerpt }} />
      </Link>
      {parts.length > 0 && (
        <ul>
          {parts.map(({ url, title }) => (
            <li key={url}>
              {/* Made by the search, so there's nothing for the build to check. */}
              <Link to={url} data-noBrokenLinkCheck>
                {title}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Results({ id, title, results: { found, more } }) {
  return (
    <section aria-labelledby={id} className={`results results--${id}`}>
      <h2 id={id}>
        {title} {found && <span className="meta">{found.total}</span>}
      </h2>
      {found && found.total === 0 && <p>Nothing here. Try fewer words.</p>}
      {found && found.total > 0 && (
        <>
          <ul>
            {found.hits.map((hit) => (
              <Hit key={hit.url} hit={hit} />
            ))}
          </ul>
          {found.hits.length < found.total && (
            <button type="button" className="as-link" onClick={more}>
              Show more
            </button>
          )}
        </>
      )}
    </section>
  );
}

export default function Search() {
  const { newest } = useDocusaurusContext().siteConfig.customFields;
  const versions = useVersions(undefined);
  const [version, setVersion] = useState(newest ?? 'current');
  const [typed, setTyped] = useState('');
  const [words, setWords] = useState('');
  const box = useRef(null);
  const docs = useResults(version, words);
  const internals = useResults('internals', words);

  // What the address asks for: the version, and after the #, the words.
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get('docs');
    if (versions.some(({ name }) => name === asked)) {
      setVersion(asked);
    }
    let from = '';
    try {
      from = decodeURIComponent(window.location.hash.slice(1));
    } catch {
      // Not something this page wrote.
    }
    setTyped(from);
    setWords(from.trim());
    box.current.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const keep = (name, text) => {
    const query = name === newest ? '' : `?docs=${name}`;
    const hash = text ? `#${encodeURIComponent(text)}` : '';
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${query}${hash}`);
  };

  // Search when the typing pauses.
  useEffect(() => {
    const wait = setTimeout(() => setWords(typed.trim()), 150);
    return () => clearTimeout(wait);
  }, [typed]);

  const label = versions.find(({ name }) => name === version).label;
  const both = [docs.found, internals.found];
  let status = '';
  if (both.includes(false)) {
    status = 'The search couldn’t load. Reload the page to try again.';
  } else if (words && !both.includes(null)) {
    const total = docs.found.total + internals.found.total;
    status = total === 1 ? '1 page' : `${total} pages`;
  }

  return (
    <Layout title="Search" description="Search Git Revenge's docs and internals.">
      <Head>
        <meta name="robots" content="noindex" />
      </Head>
      <main className="search wide">
        <h1>
          <label htmlFor="search-words">Search</label>
        </h1>
        <form role="search" onSubmit={(event) => event.preventDefault()}>
          <input
            id="search-words"
            ref={box}
            type="search"
            autoComplete="off"
            spellCheck="false"
            placeholder="A word, a setting, an ADR number"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              keep(version, event.target.value);
            }}
          />
          <label>
            Docs for{' '}
            <select
              value={version}
              onChange={(event) => {
                setVersion(event.target.value);
                keep(event.target.value, typed);
              }}
            >
              {versions.map(({ name, label: text }) => (
                <option key={name} value={name}>
                  {text}
                </option>
              ))}
            </select>
          </label>
        </form>
        <p className="meta" role="status">
          {status}
        </p>
        {words && (
          <div className="search__results">
            <Results id="docs" title={`Docs for ${label}`} results={docs} />
            <Results id="internals" title="Internals" results={internals} />
          </div>
        )}
        <p className="search__private">
          The search runs in your browser. What you type isn’t sent anywhere; the site only sees
          which parts of its index and which results were fetched.
        </p>
      </main>
    </Layout>
  );
}
