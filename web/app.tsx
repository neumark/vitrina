// React browser lifecycle and accessible views ([VIT-12](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-12.md), [VIT-13](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-13.md), [VIT-17](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-17.md)).
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { loadCatalog } from '../src/catalog.mjs';
import { resolveRuntimeConfig, fileURL } from '../src/core.mjs';
import { sanitize } from '../src/descriptions.mjs';
import { buildSuggestions, validateSuggestions, suggest } from '../src/suggestions.mjs';
import { PAGE_SIZE, filterItems, itemHref, route, text, title } from '../src/ui-model.ts';
import type { Catalog, Config, Item, SuggestionIndex } from '../src/ui-model.ts';

const configURL = new URL(new URLSearchParams(location.search).get('config') || 'config.json', location.href).href;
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

function CatalogView({ catalog, config, params, suggestions }: { catalog: Catalog; config: Config; params: URLSearchParams; suggestions: SuggestionIndex | null }) {
  const [query, setQuery] = useState(params.get('q') || '');
  const results = filterItems(catalog.items, params, config);
  const pages = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number.parseInt(params.get('page') || '', 10) || 1));
  const fields = config.display?.filters || [];
  function pageLink(n: number) {
    const p = new URLSearchParams(params);
    p.set('page', String(n));
    return '#/?' + p;
  }
  return <>
    <header className="page-heading"><p className="eyebrow">MEDIA LIBRARY</p><h1>Your collection, in view.</h1><p>{catalog.items.length} files · Browse, search and share.</p></header>
    <form id="filters" className="filters" key={params.toString()} onSubmit={event => {
      event.preventDefault();
      const query = new URLSearchParams();
      for (const [name, value] of new FormData(event.currentTarget)) query.set(name, String(value));
      location.hash = '/?' + query;
    }}>
      <div className="search-field"><label className="search">Search the collection<input type="search" name="q" value={query} onChange={event => setQuery(event.target.value)} placeholder="Titles, paths, tags and notes" /></label>
        {suggestions && query.trim() && <ul aria-label="Suggestions" className="suggestions">{suggest(suggestions, query).map(entry => <li key={entry.path}><a href={itemHref(entry.path)}>{entry.label}<span className="path"> {entry.path}</span></a></li>)}</ul>}
      </div>
      {fields.map(field => {
        const values = [...new Set(catalog.items.flatMap(item => {
          const value = item.metadata[field];
          return Array.isArray(value) ? value.map(text) : value == null ? [] : [text(value)];
        }))].sort();
        return <label key={field}>{field}<select name={'f:' + field} defaultValue={params.get('f:' + field) || ''}><option value="">All</option>{values.map(value => <option key={value} value={value}>{value}</option>)}</select></label>;
      })}
      <button type="submit">Search</button><a href="#/">Clear</a>
    </form>
    <p className="result-count">{results.length} matching {results.length === 1 ? 'file' : 'files'}</p>
    <div className="grid">{results.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(item => {
      const summary = text(item.metadata[config.display?.summary || 'summary']);
      const tags = item.metadata[config.display?.tags || 'tags'];
      return <article className="card" key={item.path}>
        <div className="kind">{item.path.split('.').pop()?.toUpperCase()}</div>
        <h2><a href={itemHref(item.path)}>{title(item, config)}</a></h2>
        <p className="path">{item.path}</p>
        {summary && <p>{summary}</p>}
        {Array.isArray(tags) && <div className="tags">{tags.map((tag, index) => <span key={index}>{text(tag)}</span>)}</div>}
      </article>;
    })}{!results.length && <p className="empty">No files match. Try another search or clear the filters.</p>}</div>
    <nav className="pagination" aria-label="Results pages">{page > 1 && <a href={pageLink(page - 1)}>Previous</a>}<span>Page {page} of {pages}</span>{page < pages && <a href={pageLink(page + 1)}>Next</a>}</nav>
  </>;
}

function ItemView({ item, config, onStatus }: { item: Item | undefined; config: Config; onStatus: (value: string) => void }) {
  const [mediaError, setMediaError] = useState(false);
  const [copied, setCopied] = useState(false);
  if (!item) return <><h1>File not found</h1><p>This file is not in the current catalog.</p><a href="#/">Browse collection</a></>;
  const url = fileURL(item.path, config.libraryUrl);
  const extension = item.path.split('.').pop()?.toLowerCase() || '';
  const metadata = Object.entries(item.metadata);
  return <>
    <a className="back" href="#/">All files</a>
    <header className="page-heading"><p className="eyebrow">{extension.toUpperCase()}</p><h1>{title(item, config)}</h1><p className="path">{item.path}</p></header>
    <div className="media">
      {['mp4', 'webm', 'mov'].includes(extension) && <video controls preload="metadata" src={url} onError={() => setMediaError(true)}>Your browser cannot play this video.</video>}
      {['mp3', 'm4a', 'ogg', 'wav'].includes(extension) && <audio controls preload="metadata" src={url} onError={() => setMediaError(true)} />}
      {['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'].includes(extension) && <img className="media-image" src={url} alt={title(item, config)} onError={() => setMediaError(true)} />}
    </div>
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

function App() {
  const [config, setConfig] = useState<Config | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [suggestions, setSuggestions] = useState<SuggestionIndex | null>(null);
  const [status, setStatus] = useState('Loading configuration…');
  const [busy, setBusy] = useState(false);
  const [hash, setHash] = useState(location.hash);
  const [theme, setTheme] = useState<ThemeChoice>(savedTheme);
  const configRef = useRef<Config | null>(null);
  const catalogRef = useRef<Catalog | null>(null);
  const busyRef = useRef(false);

  async function reload() {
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
      const next = await loadCatalog(current, configURL, { onStatus: (value: string) => setStatus(value) }) as Catalog;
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
    return () => window.removeEventListener('hashchange', onHashChange);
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
  return <>
    <a className="skip" href="#content">Skip to content</a>
    <div className="shell">
      <header className="topbar"><a href="#/" className="brand"><span className="brand-mark" aria-hidden="true">V</span><span id="site-name">{config?.site.name || 'Vitrina'}</span></a>
        <label className="theme-switch">Theme<select aria-label="Theme" value={theme} onChange={event => {
          const choice = event.target.value as ThemeChoice;
          setTheme(choice);
          try { localStorage.setItem('vitrina-theme', choice); } catch { /* private browsing */ }
        }}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
        <button id="refresh" type="button" disabled={busy} onClick={() => void reload()}>Refresh collection</button></header>
      <main id="content" tabIndex={-1}>{catalog && config
        ? pathname === '/file'
          ? <ItemView key={params.get('path') || ''} item={catalog.items.find(item => item.path === params.get('path'))} config={config} onStatus={setStatus} />
          : <CatalogView key={params.toString()} catalog={catalog} config={config} params={params} suggestions={suggestions} />
        : status.startsWith('Could not') ? 'The catalog could not be loaded. Check the configuration and access permissions, then retry.' : <p>Loading collection…</p>}</main>
      <footer><p id="status" role="status" aria-live="polite">{status}</p><span>Vitrina · Files you own. Stories you share.</span></footer>
    </div>
  </>;
}

const root = document.querySelector('#root');
if (!root) throw new Error('Vitrina root missing');
createRoot(root).render(<App />);
