// React browser lifecycle and accessible views ([VIT-57](../tickets/VIT-57.md), [VIT-12](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-12.md), [VIT-13](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-13.md), [VIT-17](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-17.md), [VIT-18](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-18.md), [VIT-21](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-21.md)).
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Directory } from './directory.tsx';
import { resolveRuntimeConfig } from '../src/core.mjs';
import { folderHref } from '../src/browse.mjs';
import { itemHref, route, text, title } from '../src/ui-model.ts';
import type { Config } from '../src/ui-model.ts';
import { IndexedCatalog, readIndexPointer } from './indexed-catalog.ts';
import type { IndexedItem, IndexedPage } from './indexed-catalog.ts';
import { Collections } from './collections.tsx';
import { Home } from './home.tsx';
import { ItemView } from './item-view.tsx';
import { BreadcrumbNav, Pages, Search, submitSearch } from './navigation.tsx';
import { CollectionCell, ItemCard, Piece } from './pieces.tsx';
import { allKinds, clock, filterNames, hrefOf, kindLabel, plural } from './presentation.ts';

const configURL = new URL('config.json', location.href).href;
type ThemeChoice = 'light' | 'dark' | 'system';
function savedTheme(): ThemeChoice {
  try {
    const choice = localStorage.getItem('vitrina-theme');
    return choice === 'light' || choice === 'dark' ? choice : 'system';
  } catch { return 'system'; }
}
function onAccent(hex: string): string {
  const channels = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  return (luminance + 0.05) / 0.05 >= 4.5 ? '#000000' : '#ffffff';
}

/** A plain folder listing: nothing searched, filtered or flattened. */
const listing = (params: URLSearchParams) => ![...params.keys()].some(key => ['q', 'all', 'type', 'in'].includes(key) || key.startsWith('f:'));

/** The worker wraps matched words in two control characters; everything else stays inert text. */
const Snippet = ({ value }: { value: string }) => <>{value.split(/(\u0002[^\u0003]*\u0003)/).map((part, index) =>
  part.startsWith('\u0002') ? <mark key={index}>{part.slice(1, -1)}</mark> : part)}</>;

function Choices({ label, options }: { label: string; options: { name: string; href: string; on: boolean }[] }) {
  return <nav className="choices" aria-label={label}><ul>{options.map(option =>
    <li key={option.name}><a href={option.href} aria-current={option.on ? 'true' : undefined}>{option.name}</a></li>)}</ul></nav>;
}

// A search or filter result, with the words that matched ([VIT-64](../tickets/VIT-64.md)).
function ResultRow({ item, config }: { item: IndexedItem; config: Config }) {
  const summary = text(item.metadata[config.display?.summary || 'summary']);
  const folder = item.browseFolder || item.path.slice(0, item.path.lastIndexOf('/') + 1);
  return <article className="card result"><div className="result-object"><Piece item={item} config={config} /></div><div>
    <h2><a href={hrefOf(item)}>{title(item, config)}</a></h2>
    <p className="muted">{kindLabel(item, config)}{folder !== '/' && <>, in <a href={folderHref(folder)}>{item.folderTitle || folder.slice(1, -1)}</a></>}</p>
    {item.hit ? <><p className="search-snippet"><Snippet value={item.hit.startMs === null ? item.hit.snippet : item.hit.snippet.replace(/^(?:\d+:)?\d+:\d{2}\s+/, '')} /></p>
      {item.hit.startMs !== null && <a className="button quiet" href={itemHref(item.hit.path) + '&t=' + Math.floor(item.hit.startMs / 1000)}>Play from {clock(item.hit.startMs)}</a>}</>
      : summary && <p>{summary}</p>}
  </div></article>;
}

// Query only the visible page or selected detail from SQLite ([VIT-43](../tickets/VIT-43.md)).
function IndexedView({ index, config, pathname, params, onStatus, onUnavailable }: {
  index: IndexedCatalog; config: Config; pathname: string; params: URLSearchParams;
  onStatus: (value: string) => void; onUnavailable: () => void;
}) {
  const [detail, setDetail] = useState<IndexedItem | null>();
  const [result, setResult] = useState<IndexedPage>();
  const [failed, setFailed] = useState(false);
  const folderPath = pathname === '/browse' ? params.get('path') || '/' : null;
  const plain = listing(params), home = pathname === '/' && plain;
  const isDetail = pathname === '/file' || pathname === '/object';
  const query = params.get('q') || '';
  useEffect(() => {
    let active = true;
    setDetail(undefined);
    setResult(undefined);
    setFailed(false);
    const request = isDetail
      ? index.request<IndexedItem | null>({
        kind: pathname === '/file' ? 'file' : 'object', key: params.get(pathname === '/file' ? 'path' : 'id') || '',
        edition: params.get('edition') || undefined,
      }).then(item => { if (active) setDetail(item); })
      : index.request<IndexedPage>({
        kind: 'page', folder: home ? '/' : folderPath, recursive: params.get('all') === '1' && !!folderPath,
        query: query.slice(0, 512), page: Number.parseInt(params.get('page') || '1', 10),
        folderPage: Number.parseInt(params.get('folderPage') || '1', 10),
        filters: (config.display?.filters || []).map(field => [field, params.get('f:' + field) || '']),
        type: params.get('type') || undefined, within: params.get('in') || undefined,
      }).then(page => { if (active) setResult(page); });
    void request.catch(() => { if (active) { setFailed(true); onUnavailable(); } });
    return () => { active = false; };
  }, [index]);
  if (failed) return <p className="wrap">Search is unavailable. Trying directory listings…</p>;
  if (isDetail) return detail === undefined ? <p className="wrap">Loading file…</p> : <ItemView index={index}
    item={detail || undefined} config={config} onStatus={onStatus} onUnavailable={onUnavailable} seekSeconds={params.has('t') ? Number(params.get('t')) : undefined} />;
  if (!result) return home ? <div className="room waiting"><p className="wrap">Opening the library…</p></div> : <p className="wrap">Loading collection…</p>;
  if (result.missingFolder) return <div className="wrap nothing"><BreadcrumbNav path={folderPath || '/'} /><h1>{query ? 'No files match.' : 'Folder not indexed'}</h1><a href="#/">Browse collection</a></div>;
  const searchPath = folderPath ? '/browse?' : '/?';
  function linkWith(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    for (const [field, value] of Object.entries(changes)) if (value === null) next.delete(field); else next.set(field, value);
    return '#' + searchPath + next;
  }
  const pageLink = (field: string, page: number) => linkWith({ [field]: String(page) });
  const label = folderPath && folderPath !== '/' ? 'Search in this folder' : config.fullText?.transcripts ? 'Search titles, notes and the words spoken in recordings' : 'Search titles and notes';
  const form = <form className="filters" role="search" onSubmit={event => submitSearch(event, folderPath === '/' ? null : folderPath, plain ? [] : [['in', params.get('in')], ['type', params.get('type')]])}>
    <Search index={index} folder={folderPath || '/'} initial={query} config={config} failed={onUnavailable} label={label} />
    {!plain && Object.entries(result.facets).filter(([, values]) => values.length).map(([field, values]) => <label key={field}>{field[0].toUpperCase() + field.slice(1)}
      <select name={'f:' + field} defaultValue={params.get('f:' + field) || ''}><option value="">All</option>
        {values.map(value => <option key={value} value={value}>{value}</option>)}
      </select></label>)}
    <button type="submit">Search</button>{!plain && <a className="clear" href={folderPath ? folderHref(folderPath) : '#/'}>Clear</a>}
  </form>;
  if (home) return <Home index={index} config={config} loose={result} search={form} onUnavailable={onUnavailable} pageLink={pageLink} />;

  const selected = params.get('type'), found = allKinds.filter(name => result.kinds[name]);
  const kindChoices = (found.length > 1 || selected) && <Choices label="Kind of file" options={[
    { name: 'Everything', href: linkWith({ type: null, page: null }), on: !selected },
    ...found.map(name => ({ name: `${filterNames[name]} (${result.kinds[name]!.toLocaleString()})`, href: linkWith({ type: name, page: null }), on: selected === name })),
  ]} />;
  const folder = result.folder, folderTitle = folder?.path === '/' ? 'Top of the library' : folder?.title;
  const pages = <Pages label="Results pages" page={result.page} pages={result.pages} link={page => pageLink('page', page)} />;

  // Folder listings show objects on shelves ([VIT-62](../tickets/VIT-62.md)).
  if (folder && params.get('all') !== '1' && !query) return <div className="wrap">
    <BreadcrumbNav path={folder.path} trail={result.trail} />
    <header className="page-heading"><h1>{folderTitle}</h1>{folder.about && <p>{folder.about}</p>}</header>
    {form}
    {result.folders.length > 0 && plain && <section aria-label="Folders"><div className="cabinet">{result.folders.map(child =>
      <CollectionCell key={child.path} folder={child} config={config} href={folderHref(child.path)} heading="h2" />)}</div>
      <Pages label="Collection pages" page={result.folderPage} pages={result.folderPages} link={page => pageLink('folderPage', page)} previous="Previous collections" next="Next collections" />
      <p className="more"><a href={linkWith({ all: '1', folderPage: null, page: null })}>All files under this folder ({folder.count})</a></p></section>}
    {kindChoices}
    {(result.total > 0 || !result.folders.length) && <p className="result-count">{plural(result.total, 'entry', 'entries')}</p>}
    <div className="grid">{result.items.map(item => <ItemCard key={item.path} item={item} config={config} />)}
      {!result.total && !result.folders.length && <p>{plain ? 'No indexed files in this folder.' : 'No files match.'}</p>}</div>
    {pages}
  </div>;

  const within = params.get('in');
  return <div className="wrap">
    {folder && <BreadcrumbNav path={folder.path} trail={result.trail} />}
    <header className="page-heading"><h1>{query ? `Results for “${query}”` : folder ? `All files in ${folderTitle}` : 'All files'}</h1>
      {folder && folder.path !== '/' && <p>Only files in {folderTitle}. <a href={'#/?' + (query ? 'q=' + encodeURIComponent(query) : 'all=1')}>Search all files</a></p>}</header>
    {form}
    <div className="choice-rows">{query && config.fullText?.transcripts && <Choices label="Where the words appear" options={[
      { name: 'Everywhere', href: linkWith({ in: null, page: null }), on: !within },
      { name: 'Spoken in recordings', href: linkWith({ in: 'spoken', page: null }), on: within === 'spoken' },
      { name: 'Titles and notes', href: linkWith({ in: 'written', page: null }), on: within === 'written' },
    ]} />}{kindChoices}</div>
    <p className="result-count" role="status">{plural(result.total, 'entry', 'entries')}</p>
    <div className="results">{result.items.map(item => <ResultRow key={item.path} item={item} config={config} />)}</div>
    {!result.total && <p className="nothing">No files match. Try fewer words, or a different spelling.</p>}
    {pages}
  </div>;
}

function ReleaseNotice({ hash, refresh }: { hash: string; refresh: number }) {
  const [target, setTarget] = useState('');
  const [dismissed, setDismissed] = useState('');
  useEffect(() => {
    const current = /\/releases\/([a-f0-9]{24})\/(?:index\.html)?$/.exec(location.pathname)?.[1];
    if (!current) return;
    const entry = new URL('../../index.html', location.href);
    let pending: AbortController | undefined;
    async function check() {
      if (document.hidden || pending) return;
      const request = pending = new AbortController();
      const timer = window.setTimeout(() => request.abort(), 8000);
      try {
        const response = await fetch(entry, {
          cache: 'no-store', mode: 'same-origin', redirect: 'error', signal: request.signal,
        });
        if (!response.ok) return;
        // Read only the relative fallback link generated by bootstrapFor.
        const active = /<noscript><a href="releases\/([a-f0-9]{24})\/index\.html">/.exec(await response.text())?.[1];
        if (!active || request.signal.aborted) return;
        setTarget(active === current ? '' : new URL(`releases/${active}/index.html`, entry).href);
      } catch {
        // A retained release is usable even if the entry point is offline.
      } finally {
        window.clearTimeout(timer);
        pending = undefined;
      }
    }
    void check();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    window.addEventListener('focus', check);
    return () => {
      pending?.abort();
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', check);
      window.removeEventListener('focus', check);
    };
  }, [refresh]);
  if (!target || target === dismissed) return null;
  return <div className="wrap notice" role="status">
    You’re viewing an archived version of this library.{' '}
    <a href={target + location.search + hash}>Open the current version</a>{' '}
    <button type="button" className="quiet" onClick={() => setDismissed(target)}>Stay here</button>
  </div>;
}

function App() {
  const [config, setConfig] = useState<Config | null>(null);
  const [indexed, setIndexed] = useState<IndexedCatalog | null>(null);
  const [degraded, setDegraded] = useState(false);
  const indexRef = useRef<IndexedCatalog | null>(null);
  const [status, setStatus] = useState('Loading configuration…');
  const [busy, setBusy] = useState(false);
  const [hash, setHash] = useState(location.hash);
  const [releaseCheck, setReleaseCheck] = useState(0);
  const [theme, setTheme] = useState<ThemeChoice>(savedTheme);
  const configRef = useRef<Config | null>(null);
  const busyRef = useRef(false);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  function chooseTheme(choice: ThemeChoice) {
    setTheme(choice);
    try { localStorage.setItem('vitrina-theme', choice); } catch { /* private browsing */ }
  }

  async function reload(forceApache = false) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      let current = configRef.current;
      if (!current) {
        const response = await fetch(configURL);
        if (!response.ok) throw new Error(`Config: HTTP ${response.status}`);
        current = resolveRuntimeConfig(await response.json(), configURL) as Config;
        configRef.current = current;
        setConfig(current);
        document.title = current.site.name + ' · Vitrina';
      }
      if (forceApache) {
        indexRef.current?.close();
        indexRef.current = null;
        setIndexed(null);
        throw new Error('Search unavailable');
      }
      const pointer = await readIndexPointer(current, configURL);
      if (!pointer) throw new Error('Missing SQLite release');
      const client = new IndexedCatalog(pointer, current);
      try {
        const info = await client.request<{ inventoryScannedAt:string }>({kind:'info'});
        indexRef.current?.close();
        indexRef.current = client;
        client.onFailure = () => { if (indexRef.current === client) void reload(true); };
        setIndexed(client);
        setDegraded(false);
        setStatus(`Storage scanned ${new Date(info.inventoryScannedAt).toLocaleString()}`);
      } catch (error) { client.close(); throw error; }
    } catch {
      setDegraded(!indexRef.current);
      setStatus(indexRef.current ? 'Could not refresh · Showing the previous complete catalog.' : 'Search unavailable. Retry with Check for new files.');
    } finally { busyRef.current = false; setBusy(false); }
  }

  useEffect(() => {
    const onHashChange = () => setHash(location.hash);
    window.addEventListener('hashchange', onHashChange);
    void reload();
    return () => { window.removeEventListener('hashchange', onHashChange); indexRef.current?.close(); };
  }, []);
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const active = theme === 'system' ? media.matches ? 'dark' : 'light' : theme;
      document.documentElement.dataset.theme = active;
      const colors = config?.site.colors || {};
      const perMode = colors.light || colors.dark;
      const overrides = perMode ? colors[active] : active === 'light' ? colors : undefined;
      for (const name of ['background', 'text', 'accent', 'on-accent']) document.documentElement.style.removeProperty('--' + name);
      if (overrides && typeof overrides === 'object') {
        for (const [name, value] of Object.entries(overrides)) if (typeof value === 'string') document.documentElement.style.setProperty('--' + name, value);
        if (typeof overrides.accent === 'string') document.documentElement.style.setProperty('--on-accent', onAccent(overrides.accent));
      }
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme, config]);
  const { pathname, params } = route(hash);
  const directory = (pathname === '/' || pathname === '/browse') && listing(params);
  const path = pathname === '/' ? '/' : params.get('path') || '/';
  useEffect(() => { if (hash) document.getElementById('content')?.focus(); }, [hash]);
  const unavailable = () => void reload(true);
  const home = pathname === '/' && directory && !degraded;
  const view = indexed && config ? pathname === '/collections'
    ? <Collections index={indexed} config={config} onUnavailable={unavailable} />
    : <IndexedView key={hash} index={indexed} config={config}
      pathname={pathname} params={params} onStatus={setStatus} onUnavailable={unavailable} />
    : degraded ? <div className="wrap degraded"><h1>Search is unavailable</h1>
      <p>You can still browse folders and open files. Choose “Check for new files” at the bottom of the page to try again.</p>
      <p><a href="#/">Browse collection</a></p><input type="search" disabled aria-label="Search unavailable" placeholder="Search unavailable" /></div>
      : home ? <div className="room waiting"><p className="wrap">Opening the library…</p></div> : <p className="wrap">Loading collection…</p>;
  const current = (here: boolean) => here ? 'page' as const : undefined;
  return <>
    <div className={home ? 'shell at-home' : 'shell'}>
      <header className="topbar"><div className="wrap"><a href="#/" className="brand" id="site-name">{config?.site.name || 'Vitrina'}</a>
        <nav aria-label="Main"><a href="#/collections" aria-current={current(pathname === '/collections')}>Collections</a>
          <a href="#/?all=1" aria-current={current(pathname === '/' && params.get('all') === '1')}>All files</a><span ref={setActions} className="top-actions" /></nav></div></header>
      <ReleaseNotice hash={hash} refresh={releaseCheck} />
      <main id="content" tabIndex={-1}>{degraded && <p role="status" className="wrap notice">SQLite catalog unavailable. Directory mode provides file names and paths without editions or indexed search.</p>}
        {directory && config && (indexed || degraded)
          ? <Directory key={'listing:'+hash} config={config} path={path} index={indexed} onFailure={unavailable} actions={actions}>{view}</Directory>
          : view}
      </main>
      <footer><div className="wrap"><p id="status" role="status" aria-live="polite">{status}</p>
        <label className="theme-switch">Theme<select aria-label="Theme" value={theme}
          onChange={event => chooseTheme(event.target.value as ThemeChoice)}
          onKeyDown={event => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
            const choice = event.key.toLowerCase() === 'd' ? 'dark' : event.key.toLowerCase() === 'l' ? 'light' : event.key.toLowerCase() === 's' ? 'system' : null;
            if (choice) { event.preventDefault(); chooseTheme(choice); }
          }}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
        <button id="refresh" className="quiet" type="button" disabled={busy} onClick={() => { setReleaseCheck(n => n + 1); void reload(); }}>Check for new files</button></div></footer>
    </div>
  </>;
}

const root = document.querySelector('#root');
if (!root) throw new Error('Vitrina root missing');
createRoot(root).render(<App />);
