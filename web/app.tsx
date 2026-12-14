// React browser lifecycle and accessible views ([VIT-12](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-12.md), [VIT-13](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-13.md), [VIT-17](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-17.md), [VIT-18](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-18.md), [VIT-21](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-21.md)).
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Directory } from './directory.tsx';
import { resolveRuntimeConfig, fileURL } from '../src/core.mjs';
import { sanitize } from '../src/descriptions.mjs';
import { folderHref, breadcrumbs } from '../src/browse.mjs';
import { itemHref, route, text, title } from '../src/ui-model.ts';
import type { Config } from '../src/ui-model.ts';
import { ViewerBoundary, viewerFor } from './file-viewers.tsx';
import { IndexedCatalog, objectHref, readIndexPointer } from './indexed-catalog.ts';
import type { IndexedItem, IndexedPage } from './indexed-catalog.ts';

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

function BreadcrumbNav({ path, isFile = false }: { path: string; isFile?: boolean }) {
  const parts = breadcrumbs(path, isFile);
  return <nav className="breadcrumbs" aria-label="Breadcrumb"><ol>{parts.map((part, index) => <li key={index}>{index === parts.length - 1
    ? <span aria-current="page">{part.name}</span>
    : <a href={part.path === '/' ? '#/' : folderHref(part.path)}>{part.name}</a>}</li>)}</ol></nav>;
}

// Scoped SQLite typeahead ([VIT-48](../tickets/VIT-48.md)).
function Search({index, folder, initial, config, failed}: {index:IndexedCatalog; folder:string; initial:string; config:Config; failed:()=>void}) {
  const [query, setQuery] = useState(initial);
  const [items, show] = useState<IndexedItem[]>([]);
  const [editing, edit] = useState(false);
  useEffect(() => {
    if (!editing || !query.trim()) return;
    let active = true;
    const timer = setTimeout(() => {
      void index.request<IndexedItem[]>({kind:'suggest',folder,query:query.slice(0,512)})
        .then(rows => { if (active) show(rows); }, () => { if (active) failed(); });
    },150);
    return () => { active=false; clearTimeout(timer); };
  },[query,editing,index,folder]);
  return <div className="search-field"><label className="search">Search the collection<input type="search" name="q" value={query} maxLength={512}
    onChange={event => { edit(true);show([]);setQuery(event.target.value); }} placeholder="Titles, paths, tags and notes" /></label>
    {!!items.length && <ul aria-label="Suggestions" className="suggestions">{items.map(item => <li key={item.path}>
      <a href={item.objectId ? objectHref(item.objectId) : itemHref(item.path)}>{title(item,config)}<span className="path"> {item.path}</span></a></li>)}</ul>}
  </div>;
}

function ItemView({ item, config, onStatus, seekSeconds }: { item: IndexedItem | undefined; config: Config; onStatus: (value: string) => void; seekSeconds?: number }) {
  const [mediaError, setMediaError] = useState(false);
  const [copied, setCopied] = useState(false);
  if (!item) return <><h1>File not found</h1><p>This file is not in the current catalog.</p><a href="#/">Browse collection</a></>;
  const url = fileURL(item.path, config.libraryUrl);
  const extension = item.path.split('.').pop()?.toLowerCase() || '';
  const metadata = Object.entries(item.metadata);
  const Viewer = viewerFor(item.path);
  const onError = () => setMediaError(true);
  return <>
    <a className="back" href="#/">All files</a>
    <BreadcrumbNav path={item.browseFolder || item.path} isFile={!item.browseFolder} />
    <header className="page-heading"><p className="eyebrow">{extension.toUpperCase()}</p><h1>{title(item, config)}</h1><p className="path">{item.path}</p></header>
    {item.objectId && item.editions && <nav aria-label="Available editions"><ul>{item.editions.map(edition =>
      <li key={edition.path}><a href={objectHref(item.objectId!, edition.path)} aria-current={edition.path === item.path ? 'true' : undefined}>
        {edition.label || edition.path.split('/').pop()}
      </a></li>)}</ul></nav>}
    {Viewer && <div className="media"><ViewerBoundary onError={onError}>
      <Viewer url={url} title={title(item, config)} onError={onError} seekSeconds={seekSeconds} />
    </ViewerBoundary></div>}
    <p id="media-error" hidden={!mediaError} role="status">This file is unavailable or your browser cannot play it. Try opening or downloading it.</p>
    <div className="actions"><a className="button" href={url} target="_blank" rel="noopener">Open file</a><a href={url} download>Download</a><button type="button" id="copy-link" onClick={async () => {
      try { await navigator.clipboard.writeText(location.href); setCopied(true); }
      catch { onStatus('Copy this page’s address to share the file.'); }
    }}>{copied ? 'Link copied' : 'Copy link'}</button></div>
    <div className="detail-grid"><section className="description">{item.description
      ? <div dangerouslySetInnerHTML={{ __html: sanitize(item.description.html, new URL(item.description.source, location.origin).href) }} />
      : <p className="muted">No description yet.</p>}</section>
      {metadata.length > 0 && <aside><h2>File details</h2><dl>{metadata.map(([field, value]) => <React.Fragment key={field}><dt>{field}</dt><dd>{text(value)}</dd></React.Fragment>)}</dl></aside>}
    </div>
  </>;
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
  const home = pathname === '/' && ![...params.keys()].some(key => key === 'q' || key === 'all' || key.startsWith('f:'));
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
      }).then(page => { if (active) setResult(page); });
    void request.catch(() => { if (active) { setFailed(true); onUnavailable(); } });
    return () => { active = false; };
  }, [index]);
  if (failed) return <p>SQLite catalog unavailable. Trying directory listings…</p>;
  if (isDetail) return detail === undefined ? <p>Loading file…</p> : <ItemView
    item={detail || undefined} config={config} onStatus={onStatus} seekSeconds={params.has('t') ? Number(params.get('t')) : undefined} />;
  if (!result) return <p>Loading collection…</p>;
  if (result.missingFolder) return <><BreadcrumbNav path={folderPath || '/'}/><h1>{query ? 'No files match.' : 'Folder not indexed'}</h1><a href="#/">Browse collection</a></>;
  const searchPath = folderPath ? '/browse?' : '/?';
  function pageLink(field: string, page: number) {
    const next = new URLSearchParams(params);
    next.set(field, String(page));
    return '#' + searchPath + next;
  }
  return <>
    {folderPath && <BreadcrumbNav path={folderPath} />}
    <header className="page-heading"><p className="eyebrow">MEDIA LIBRARY</p><h1>{home ? 'Explore your library' : result.folder?.name || 'Your collection, in view.'}</h1></header>
    {home && <a href="#/?all=1">All files</a>}
    {folderPath && params.get('all') !== '1' && result.folders.length > 0 &&
      <p><a href={folderHref(folderPath) + '&all=1'}>All files under this folder ({result.folder?.count})</a></p>}
    {result.folders.length > 0 && <div className="folder-grid">{result.folders.map(folder =>
      <article className="folder-card" key={folder.path}><h2><a href={folderHref(folder.path)}>{folder.name}</a></h2><p>{folder.count} entries</p></article>)}</div>}
    {result.folderPages > 1 && <nav className="pagination" aria-label="Collection pages">
      {result.folderPage > 1 && <a href={pageLink('folderPage', result.folderPage - 1)}>Previous collections</a>}
      <span>Page {result.folderPage} of {result.folderPages}</span>
      {result.folderPage < result.folderPages && <a href={pageLink('folderPage', result.folderPage + 1)}>Next collections</a>}</nav>}
    <form className="filters" onSubmit={event => {
      event.preventDefault();
      const request = new URLSearchParams();
      for (const [field, value] of new FormData(event.currentTarget)) request.set(field, String(value));
      if (folderPath) { request.set('path', folderPath); request.set('all', '1'); }
      location.hash = searchPath + request;
    }}>
      <Search index={index} folder={folderPath || '/'} initial={query} config={config} failed={onUnavailable}/>
      {!home && Object.entries(result.facets).map(([field, values]) => <label key={field}>{field}
        <select name={'f:' + field} defaultValue={params.get('f:' + field) || ''}><option value="">All</option>
          {values.map(value => <option key={value} value={value}>{value}</option>)}
        </select></label>)}
      <button type="submit">Search</button><a href={folderPath ? folderHref(folderPath) : '#/'}>Clear</a>
    </form>
    {folderPath && <p className="scope">Folder scope: {folderPath} · <a href={'#/?q=' + encodeURIComponent(query)}>Search all files</a></p>}
    <p className="result-count">{result.total} {result.total === 1 ? 'entry' : 'entries'}</p>
    <div className="grid">{result.items.map(item => <article className="card" key={item.path}>
      <h2><a href={item.objectId ? objectHref(item.objectId) : itemHref(item.path)}>{title(item, config)}</a></h2>
      <p className="path">{item.path}</p>
      {text(item.metadata[config.display?.summary || 'summary']) && <p>{text(item.metadata[config.display?.summary || 'summary'])}</p>}
      {item.hit && <p className="search-snippet">{item.hit.kind === 'transcript' ? 'Transcript' : 'Description'}: {item.hit.snippet}
        {item.hit.startMs !== null && <a href={itemHref(item.hit.path) + '&t=' + Math.floor(item.hit.startMs / 1000)}> · Jump to {Math.floor(item.hit.startMs / 60000)}:{String(Math.floor(item.hit.startMs / 1000) % 60).padStart(2, '0')}</a>}</p>}
    </article>)}{!result.total && <p>{home || (folderPath && !params.has('q') && !params.has('all')) ? 'No indexed files in this folder.' : 'No files match.'}</p>}</div>
    <nav className="pagination" aria-label="Results pages">{result.page > 1 && <a href={pageLink('page', result.page - 1)}>Previous</a>}
      <span>Page {result.page} of {result.pages}</span>{result.page < result.pages && <a href={pageLink('page', result.page + 1)}>Next</a>}</nav>
  </>;
}

function App() {
  const [config, setConfig] = useState<Config | null>(null);
  const [indexed, setIndexed] = useState<IndexedCatalog | null>(null);
  const [degraded, setDegraded] = useState(false);
  const indexRef = useRef<IndexedCatalog | null>(null);
  const [status, setStatus] = useState('Loading configuration…');
  const [busy, setBusy] = useState(false);
  const [hash, setHash] = useState(location.hash);
  const [theme, setTheme] = useState<ThemeChoice>(savedTheme);
  const configRef = useRef<Config | null>(null);
  const busyRef = useRef(false);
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
      setStatus(indexRef.current ? 'Could not refresh · Showing the previous complete catalog.' : 'Search unavailable. Retry with Refresh collection.');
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
  const directory = (pathname === '/' || pathname === '/browse') && ![...params.keys()].some(k=> k==='q' || k==='all' || k.startsWith('f:'));
  const path = pathname === '/' ? '/' : params.get('path') || '/';
  useEffect(() => { if (hash) document.getElementById('content')?.focus(); }, [hash]);
  const unavailable = () => void reload(true);
  const view = indexed && config ? <IndexedView key={hash} index={indexed} config={config}
    pathname={pathname} params={params} onStatus={setStatus} onUnavailable={unavailable} />
    : degraded ? <><a href="#/">Browse collection</a><input type="search" disabled aria-label="Search unavailable"/></>
    : <p>Loading collection…</p>;
  return <>
    <a className="skip" href="#content">Skip to content</a>
    <div className="shell">
      <header className="topbar"><a href="#/" className="brand"><span className="brand-mark" aria-hidden="true">V</span><span id="site-name">{config?.site.name || 'Vitrina'}</span></a>
        <label className="theme-switch">Theme<select aria-label="Theme" value={theme}
          onChange={event => chooseTheme(event.target.value as ThemeChoice)}
          onKeyDown={event => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
            const choice = event.key.toLowerCase() === 'd' ? 'dark' : event.key.toLowerCase() === 'l' ? 'light' : event.key.toLowerCase() === 's' ? 'system' : null;
            if (choice) { event.preventDefault(); chooseTheme(choice); }
          }}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
        <button id="refresh" type="button" disabled={busy} onClick={() => void reload()}>Refresh collection</button></header>
      <main id="content" tabIndex={-1}>{degraded && <p role="status">SQLite catalog unavailable. Directory mode provides file names and paths without editions or indexed search.</p>}
        {directory && config && (indexed || degraded)
          ? <Directory key={'listing:'+hash} config={config} path={path} index={indexed} onFailure={unavailable}>{view}</Directory>
          : view}
      </main>
      <footer><p id="status" role="status" aria-live="polite">{status}</p><span>Vitrina · Files you own. Stories you share.</span></footer>
    </div>
  </>;
}

const root = document.querySelector('#root');
if (!root) throw new Error('Vitrina root missing');
createRoot(root).render(<App />);
