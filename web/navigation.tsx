// Breadcrumbs, paging and search entry shared by the viewer's screens ([VIT-58](../tickets/VIT-58.md)).
import React, { useEffect, useState } from 'react';
import { breadcrumbs, folderHref } from '../src/browse.mjs';
import { title } from '../src/ui-model.ts';
import type { Config } from '../src/ui-model.ts';
import type { IndexedCatalog, IndexedItem, Trail } from './indexed-catalog.ts';
import { hrefOf } from './presentation.ts';

export function BreadcrumbNav({ path, isFile = false, trail = [], current }: { path: string; isFile?: boolean; trail?: Trail; current?: string }) {
  const parts = breadcrumbs(path, isFile);
  return <nav className="breadcrumbs" aria-label="Breadcrumb"><ol>{parts.map((part, index) => {
    const name = trail.find(folder => folder.path === part.path)?.title || part.name;
    return <li key={index}>{index === parts.length - 1
      ? <span aria-current="page">{current || name}</span>
      : <a href={part.path === '/' ? '#/' : folderHref(part.path)}>{name}</a>}</li>;
  })}</ol></nav>;
}

export function Pages({ label, page, pages, link, previous = 'Previous', next = 'Next' }: {
  label: string; page: number; pages: number; link: (page: number) => string; previous?: string; next?: string;
}) {
  if (pages < 2) return null;
  return <nav className="pagination" aria-label={label}>{page > 1 && <a href={link(page - 1)}>{previous}</a>}
    <span>Page {page} of {pages}</span>{page < pages && <a href={link(page + 1)}>{next}</a>}</nav>;
}

// Scoped SQLite typeahead ([VIT-48](../tickets/VIT-48.md)).
export function Search({ index, folder, initial, config, failed, label }: {
  index: IndexedCatalog; folder: string; initial: string; config: Config; failed: () => void; label: string;
}) {
  const [query, setQuery] = useState(initial);
  const [items, show] = useState<IndexedItem[]>([]);
  const [editing, edit] = useState(false);
  useEffect(() => {
    if (!editing || !query.trim()) return;
    let active = true;
    const timer = setTimeout(() => {
      void index.request<IndexedItem[]>({ kind: 'suggest', folder, query: query.slice(0, 512) })
        .then(rows => { if (active) show(rows); }, () => { if (active) failed(); });
    }, 150);
    return () => { active = false; clearTimeout(timer); };
  }, [query, editing, index, folder]);
  return <div className="search-field"><label className="search">{label}<input type="search" name="q" value={query} maxLength={512}
    onChange={event => { edit(true); show([]); setQuery(event.target.value); }} placeholder="A name, a place, a year" /></label>
    {!!items.length && <ul aria-label="Suggestions" className="suggestions">{items.map(item => <li key={item.path}>
      <a href={hrefOf(item)}>{title(item, config)}<span className="path"> {item.path}</span></a></li>)}</ul>}
  </div>;
}

/** Sends the form to the results screen, keeping a folder scope when there is one. */
export function submitSearch(event: React.FormEvent<HTMLFormElement>, folder: string | null, keep: [string, string | null][] = []) {
  event.preventDefault();
  const request = new URLSearchParams();
  for (const [field, value] of new FormData(event.currentTarget)) if (field === 'q' || value) request.set(field, String(value));
  if (folder) { request.set('path', folder); request.set('all', '1'); }
  for (const [field, value] of keep) if (value) request.set(field, value);
  location.hash = (folder ? '/browse?' : '/?') + request;
}
