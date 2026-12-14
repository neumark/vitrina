// Every collection, as a cabinet or a plain list ([VIT-61](../tickets/VIT-61.md)).
import React, { useEffect, useState } from 'react';
import { folderHref } from '../src/browse.mjs';
import type { Config } from '../src/ui-model.ts';
import type { CollectionsPage, IndexedCatalog } from './indexed-catalog.ts';
import { contents, plural } from './presentation.ts';
import { CollectionCell } from './pieces.tsx';

type View = 'cabinet' | 'list';
function savedView(): View {
  try { return localStorage.getItem('vitrina-collections') === 'list' ? 'list' : 'cabinet'; } catch { return 'cabinet'; }
}

export function Collections({ index, config, onUnavailable }: { index: IndexedCatalog; config: Config; onUnavailable: () => void }) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [view, setView] = useState<View>(savedView);
  const [result, setResult] = useState<CollectionsPage>();
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      void index.request<CollectionsPage>({ kind: 'collections', query, page })
        .then(found => { if (active) setResult(found); }, () => { if (active) onUnavailable(); });
    }, result ? 150 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [index, query, page]);
  function choose(next: View) {
    setView(next);
    try { localStorage.setItem('vitrina-collections', next); } catch { /* private browsing */ }
  }
  return <div className="wrap">
    <header className="page-heading split"><div><h1>Collections</h1><p>Everything in the library, kept in the folders it lives in.</p></div>
      <div className="collection-tools"><label>Find a collection<input type="search" value={query} maxLength={200}
        onChange={event => { setQuery(event.target.value); setPage(1); }} /></label>
        <div role="group" aria-label="View" className="view-choice">{(['cabinet', 'list'] as const).map(name =>
          <button type="button" key={name} className="quiet" aria-pressed={view === name} onClick={() => choose(name)}>
            <svg viewBox="0 0 18 18" aria-hidden="true"><path d={name === 'cabinet' ? 'M2 2h14v14H2zM9 2v14M2 9h14' : 'M2 4h14M2 9h14M2 14h14'} /></svg>
            {name === 'cabinet' ? 'Cabinet' : 'List'}</button>)}</div></div></header>
    {!result ? <p>Loading collections…</p> : <>
      <p className="sr-only" role="status">{plural(result.total, 'collection')}</p>
      {result.groups.map(group => <section className="collection-group" key={group.path}>
        {group.path !== '/' ? <div className="group-heading"><h2><a href={folderHref(group.path)}>{group.title}</a></h2><p>{plural(group.count, 'item')}</p></div>
          : result.groups.length > 1 && <div className="group-heading"><h2>More collections</h2></div>}
        {view === 'cabinet' ? <div className="cabinet">{group.collections.map(folder =>
          <CollectionCell key={folder.path} folder={folder} config={config} href={folderHref(folder.path)} />)}</div>
          : <ul className="collection-list">{group.collections.map(folder => <li key={folder.path}><a href={folderHref(folder.path)}>
            <strong>{folder.title}</strong><span>{contents(folder.kinds)}</span></a></li>)}</ul>}
      </section>)}
      {!result.total && (query.trim() ? <section className="nothing"><h2>No collection has that name</h2>
        <p>It may be the title of a single file. <a href={'#/?q=' + encodeURIComponent(query)}>Search all files</a> or clear the box to see every collection.</p></section>
        : <section className="nothing"><h2>No collections yet</h2><p>Files placed in a folder appear here as a collection.</p></section>)}
      {result.pages > 1 && <nav className="pagination" aria-label="Collection pages">
        <button type="button" className="quiet" disabled={result.page < 2} onClick={() => setPage(result.page - 1)}>Previous</button>
        <span>Page {result.page} of {result.pages}</span>
        <button type="button" className="quiet" disabled={result.page >= result.pages} onClick={() => setPage(result.page + 1)}>Next</button></nav>}
      {result.loose > 0 && !query.trim() && <p className="notice"><a href={folderHref('/')}>{plural(result.loose, 'file')}</a> not in a collection.</p>}
    </>}
  </div>;
}
