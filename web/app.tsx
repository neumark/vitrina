// React browser lifecycle and accessible views ([VIT-12](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-12.md), [VIT-13](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-13.md), [VIT-17](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-17.md), [VIT-18](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-18.md), [VIT-21](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-21.md)).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { loadCatalog } from '../src/catalog.mjs';
import { resolveRuntimeConfig, fileURL } from '../src/core.mjs';
import { sanitize } from '../src/descriptions.mjs';
import { buildSuggestions, validateSuggestions, suggest } from '../src/suggestions.mjs';
import { buildFolders, folderHref, breadcrumbs } from '../src/browse.mjs';
import { PAGE_SIZE, filterItems, itemHref, route, text, title } from '../src/ui-model.ts';
import type { Catalog, Config, Item, SuggestionIndex, FullTextHit } from '../src/ui-model.ts';
import { ViewerBoundary, viewerFor } from './file-viewers.tsx';
import { IndexedCatalog, objectHref, readIndexPointer } from './indexed-catalog.ts';
import type { IndexedItem, IndexedPage } from './indexed-catalog.ts';

const configURL = new URL(new URLSearchParams(location.search).get('config') || 'config.json', location.href).href;
type Folder = { path: string; name: string; count: number; direct: Item[]; children: Set<string> };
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

function FolderCards({ paths, folders }: { paths: Set<string>; folders: Map<string, Folder> }) {
  return <div className="folder-grid">{[...paths].sort((a, b) => a.localeCompare(b)).map(path => {
    const folder = folders.get(path)!;
    return <article className="folder-card" key={path}><h2><a href={folderHref(path)}>{folder.name}</a></h2><p>{folder.count} {folder.count === 1 ? 'file' : 'files'}</p></article>;
  })}</div>;
}

function CatalogView({ catalog, config, params, suggestions, folders, folder, home, fullText }: {
  catalog: Catalog; config: Config; params: URLSearchParams; suggestions: SuggestionIndex | null;
  folders: Map<string, Folder>; folder?: Folder; home: boolean;
  fullText?: { query: string; hits: FullTextHit[]; pending: boolean; error?: string } | null;
}) {
  const [query, setQuery] = useState(params.get('q') || '');
  const scoped = folder
    ? params.get('all') === '1' ? catalog.items.filter(item => item.path.startsWith(folder.path)) : folder.direct
    : home ? folders.get('/')!.direct : catalog.items;
  const baseResults = filterItems(scoped, params, config);
  const hits = fullText?.query === params.get('q') ? fullText.hits : [];
  const hitByPath = new Map(hits.map(hit => [hit.path, hit]));
  const matched = new Set(baseResults.map(item => item.path));
  const withoutQuery = new URLSearchParams(params);
  withoutQuery.delete('q');
  const additional = hits.flatMap(hit => {
    const item = scoped.find(candidate => candidate.path === hit.path);
    if (!item || matched.has(item.path) || !filterItems([item], withoutQuery, config).length) return [];
    matched.add(item.path);
    return [item];
  });
  const results = [...baseResults, ...additional];
  const pages = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number.parseInt(params.get('page') || '', 10) || 1));
  const fields = home ? [] : config.display?.filters || [];
  function pageLink(n: number) {
    const p = new URLSearchParams(params);
    p.set('page', String(n));
    return (folder ? '#/browse?' : '#/?') + p;
  }
  return <>
    {folder && <BreadcrumbNav path={folder.path} />}
    <header className="page-heading"><p className="eyebrow">MEDIA LIBRARY</p><h1>{home ? 'Explore your library' : folder ? folder.name : 'Your collection, in view.'}</h1><p>{catalog.items.length} files · Browse, search and share.</p></header>
    {home && <><p>Browse a collection, or search every file.</p><a href="#/?all=1">All files</a><FolderCards paths={folders.get('/')!.children} folders={folders} /></>}
    {folder && <><FolderCards paths={folder.children} folders={folders} />{params.get('all') !== '1' && folder.count > folder.direct.length && <p><a href={folderHref(folder.path) + '&all=1'}>All files under this folder ({folder.count})</a></p>}</>}
    <form id="filters" className="filters" key={params.toString()} onSubmit={event => {
      event.preventDefault();
      const request = new URLSearchParams();
      for (const [name, value] of new FormData(event.currentTarget)) request.set(name, String(value));
      if (folder) { request.set('path', folder.path); request.set('all', '1'); }
      location.hash = (folder ? '/browse?' : '/?') + request;
    }}>
      <div className="search-field"><label className="search">Search the collection<input type="search" name="q" value={query} onChange={event => setQuery(event.target.value)} placeholder="Titles, paths, tags and notes" /></label>
        {suggestions && query.trim() && <ul aria-label="Suggestions" className="suggestions">{suggest(suggestions, query, folder ? 20 : 8).filter(entry => !folder || entry.path.startsWith(folder.path)).slice(0, 8).map(entry => <li key={entry.path}><a href={itemHref(entry.path)}>{entry.label}<span className="path"> {entry.path}</span></a></li>)}</ul>}
      </div>
      {fields.map(field => {
        const values = [...new Set(scoped.flatMap(item => {
          const value = item.metadata[field];
          return Array.isArray(value) ? value.map(text) : value == null ? [] : [text(value)];
        }))].sort();
        return <label key={field}>{field}<select name={'f:' + field} defaultValue={params.get('f:' + field) || ''}><option value="">All</option>{values.map(value => <option key={value} value={value}>{value}</option>)}</select></label>;
      })}
      <button type="submit">Search</button><a href={folder ? folderHref(folder.path) : '#/'}>Clear</a>
    </form>
    {folder && <p className="scope">Folder scope: {folder.path} · <a href={'#/?q=' + encodeURIComponent(query)}>Search all files</a></p>}
    {fullText?.query === params.get('q') && fullText.pending && <p role="status">Searching transcript passages… Results may be incomplete.</p>}
    {fullText?.query === params.get('q') && fullText.error && <p role="status">Transcript search unavailable; showing available catalog results.</p>}
    <p className="result-count">{home ? `${results.length} files at the library root` : `${results.length} matching ${results.length === 1 ? 'file' : 'files'}`}</p>
    <div className="grid">{results.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(item => {
      const summary = text(item.metadata[config.display?.summary || 'summary']);
      const tags = item.metadata[config.display?.tags || 'tags'];
      const hit = hitByPath.get(item.path);
      return <article className="card" key={item.path}>
        <div className="kind">{item.path.split('.').pop()?.toUpperCase()}</div>
        <h2><a href={itemHref(item.path)}>{title(item, config)}</a></h2>
        <p className="path">{item.path}</p>
        {summary && <p>{summary}</p>}
        {hit && <p className="search-snippet">{hit.kind === 'transcript' ? 'Transcript' : 'Description'}: {hit.snippet}{hit.startMs !== null && <a href={itemHref(item.path) + '&t=' + Math.floor(hit.startMs / 1000)}> · Jump to {Math.floor(hit.startMs / 60_000)}:{String(Math.floor(hit.startMs / 1000) % 60).padStart(2, '0')}</a>}</p>}
        {Array.isArray(tags) && <div className="tags">{tags.map((tag, index) => <span key={index}>{text(tag)}</span>)}</div>}
      </article>;
    })}{!results.length && <p className="empty">{home ? 'Choose a collection to browse.' : folder && !query ? 'Open a child folder or show all files under this folder.' : 'No files match. Try another search or clear the filters.'}</p>}</div>
    <nav className="pagination" aria-label="Results pages">{page > 1 && <a href={pageLink(page - 1)}>Previous</a>}<span>Page {page} of {pages}</span>{page < pages && <a href={pageLink(page + 1)}>Next</a>}</nav>
  </>;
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
  if (result.missingFolder) return <><h1>Folder not found</h1><a href="#/">Browse collection</a></>;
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
      <label className="search">Search the collection<input type="search" name="q" defaultValue={query} placeholder="Titles, paths, tags and notes" /></label>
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
        {item.hit.startMs !== null && <a href={itemHref(item.hit.path) + '&t=' + Math.floor(item.hit.startMs / 1000)}> · Jump to passage</a>}</p>}
    </article>)}{!result.total && <p>No files match.</p>}</div>
    <nav className="pagination" aria-label="Results pages">{result.page > 1 && <a href={pageLink('page', result.page - 1)}>Previous</a>}
      <span>Page {result.page} of {result.pages}</span>{result.page < result.pages && <a href={pageLink('page', result.page + 1)}>Next</a>}</nav>
  </>;
}

function App() {
  const [config, setConfig] = useState<Config | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [suggestions, setSuggestions] = useState<SuggestionIndex | null>(null);
  const [fullText, setFullText] = useState<{ query: string; hits: FullTextHit[]; pending: boolean; error?: string } | null>(null);
  const [indexed, setIndexed] = useState<IndexedCatalog | null>(null);
  const [degraded, setDegraded] = useState(false);
  const indexRef = useRef<IndexedCatalog | null>(null);
  const [status, setStatus] = useState('Loading configuration…');
  const [busy, setBusy] = useState(false);
  const [hash, setHash] = useState(location.hash);
  const [theme, setTheme] = useState<ThemeChoice>(savedTheme);
  const configRef = useRef<Config | null>(null);
  const catalogRef = useRef<Catalog | null>(null);
  const busyRef = useRef(false);
  const workerRef = useRef<Worker | null>(null);
  const requestId = useRef(0);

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
      let useApache = forceApache;
      if (!forceApache) {
        let client: IndexedCatalog | undefined;
        try {
          const pointer = await readIndexPointer(current, configURL);
          if (pointer) {
            client = new IndexedCatalog(pointer, current);
            const info = await client.request<{ inventoryScannedAt: string }>({ kind: 'info' });
            indexRef.current?.close();
            indexRef.current = client;
            setIndexed(client);
            setDegraded(false);
            setStatus(`Storage scanned ${new Date(info.inventoryScannedAt).toLocaleString()}`);
            return;
          }
        } catch {
          client?.close();
          useApache = true;
        }
      }
      let sourceConfig = current;
      if (useApache) {
        setDegraded(true);
        if (forceApache) {
          indexRef.current?.close();
          indexRef.current = null;
          setIndexed(null);
        }
        const apache = (current as Config & { directorySources: { id: string; type: string; url?: string }[] })
          .directorySources.find(source => source.type === 'apache' && source.url);
        if (!apache) throw new Error('SQLite unavailable and no Apache listing is configured');
        sourceConfig = { ...current, catalogUrl: undefined,
          metadataSchema: undefined, directorySources: [{ ...apache, load: 'live' }], inventory: apache.id, descriptionSources: [],
        } as Config;
      }
      const next = await loadCatalog(sourceConfig, configURL, { onStatus: (value: string) => setStatus(value) }) as Catalog;
      indexRef.current?.close();
      indexRef.current = null;
      setIndexed(null);
      catalogRef.current = next;
      setCatalog(next);
      setSuggestions(null);
      try {
        const index = next.suggestionsUrl
          ? await (async () => { const response = await fetch(next.suggestionsUrl!); if (!response.ok) throw new Error('Suggestion index unavailable'); return response.json(); })()
          : await buildSuggestions(next, current);
        setSuggestions(await validateSuggestions(index, next, current) as SuggestionIndex);
      } catch {
        setSuggestions(await buildSuggestions(next, current) as SuggestionIndex);
      }
      const snapshots = (next.sources || []).filter(source => source.load === 'snapshot' && source.retrievedAt)
        .map(source => `${source.id} snapshot: ${new Date(source.retrievedAt!).toLocaleString()}`).join(' · ');
      setStatus(`Updated ${new Date(next.builtAt).toLocaleString()}${next.diagnostics.length ? ' · ' + next.diagnostics.join(' · ') : ''}${snapshots ? ' · ' + snapshots : ''}`);
    } catch (error) {
      setStatus(`Could not refresh: ${error instanceof Error ? error.message : String(error)}${catalogRef.current ? ' · Showing the previous complete catalog.' : ''}`);
    } finally { busyRef.current = false; setBusy(false); }
  }

  useEffect(() => {
    const onHashChange = () => setHash(location.hash);
    window.addEventListener('hashchange', onHashChange);
    void reload();
    return () => { window.removeEventListener('hashchange', onHashChange); indexRef.current?.close(); };
  }, []);
  useEffect(() => {
    const query = route(hash).params.get('q')?.trim();
    if (!query || !catalog?.fullTextUrl || !suggestions?.catalogHash) { setFullText(null); return; }
    const id = ++requestId.current;
    setFullText({ query, hits: [], pending: true });
    try {
      const worker = workerRef.current ||= new Worker(new URL('./fulltext-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<{ id: number; results?: FullTextHit[]; error?: string }>) => {
        if (event.data.id !== requestId.current) return;
        setFullText({ query, hits: event.data.results || [], pending: false, ...(event.data.error ? { error: event.data.error } : {}) });
      };
      worker.onerror = () => { if (id === requestId.current) setFullText({ query, hits: [], pending: false, error: 'unavailable' }); };
      worker.postMessage({ id, url: catalog.fullTextUrl, catalogHash: suggestions.catalogHash, query });
    } catch { setFullText({ query, hits: [], pending: false, error: 'unavailable' }); }
    return () => { requestId.current++; };
  }, [hash, catalog, suggestions]);
  useEffect(() => () => workerRef.current?.terminate(), []);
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
  const folders = useMemo(() => buildFolders(catalog?.items || []) as Map<string, Folder>, [catalog]);
  const folder = pathname === '/browse' ? folders.get(params.get('path') || '/') : undefined;
  const home = pathname === '/' && !params.has('q') && !params.has('all') && ![...params.keys()].some(key => key.startsWith('f:'));
  useEffect(() => { if (hash) document.getElementById('content')?.focus(); }, [hash]);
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
        {indexed && config ? <IndexedView key={hash} index={indexed} config={config} pathname={pathname} params={params}
          onStatus={setStatus} onUnavailable={() => void reload(true)} /> : catalog && config
        ? pathname === '/file'
          ? <ItemView key={params.get('path') || ''} item={catalog.items.find(item => item.path === params.get('path'))} config={config} onStatus={setStatus} seekSeconds={params.get('t') ? Number(params.get('t')) : undefined} />
          : pathname === '/browse' && !folder ? <><h1>Folder not found</h1><a href="#/">Browse collection</a></>
          : <CatalogView key={hash} catalog={catalog} config={config} params={params} suggestions={suggestions} folders={folders} folder={folder} home={home} fullText={fullText} />
        : status.startsWith('Could not') ? 'The catalog could not be loaded. Check the configuration and access permissions, then retry.' : <p>Loading collection…</p>}</main>
      <footer><p id="status" role="status" aria-live="polite">{status}</p><span>Vitrina · Files you own. Stories you share.</span></footer>
    </div>
  </>;
}

const root = document.querySelector('#root');
if (!root) throw new Error('Vitrina root missing');
createRoot(root).render(<App />);
