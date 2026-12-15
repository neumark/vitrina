// Home: search, one collection on show in a lit case, then shelves ([VIT-60](../tickets/VIT-60.md)).
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { folderHref } from '../src/browse.mjs';
import { title } from '../src/ui-model.ts';
import type { Config } from '../src/ui-model.ts';
import type { Collection, HomePage, IndexedCatalog, IndexedItem, IndexedPage } from './indexed-catalog.ts';
import { contents, hrefOf, kind, kindLabel } from './presentation.ts';
import { ItemCard, Piece } from './pieces.tsx';
import { Pages } from './navigation.tsx';

const SHELVES = 4;

/** Puts the most striking file in the middle, with up to three others around it. */
function arrange(items: IndexedItem[]): { item: IndexedItem; main: boolean }[] {
  const rank = ['video', 'tree', 'photo', 'audio', 'document'];
  const main = [...items].sort((a, b) => rank.indexOf(kind(a.path)) - rank.indexOf(kind(b.path)))[0];
  if (!main) return [];
  const rest = items.filter(item => item !== main), still = rest.filter(item => kind(item.path) !== 'video');
  const [left, ...right] = still.length ? still.slice(0, 3) : rest.slice(0, 2);
  return [...(left ? [{ item: left, main: false }] : []), { item: main, main: true }, ...right.map(item => ({ item, main: false }))];
}

function DisplayCase({ collections, config }: { collections: Collection[]; config: Config }) {
  const [turn, setTurn] = useState(() => Math.max(0, collections.findIndex(folder => folder.path === config.site.caseCollection)));
  const shown = collections[turn % collections.length];
  const scroller = useRef<HTMLDivElement>(null);
  // Where the case is wider than the screen, open on its main object.
  useLayoutEffect(() => {
    const box = scroller.current, main = box?.querySelector<HTMLElement>('.main');
    if (!box || !main) return;
    // Photos widen the row as they load, so centre again each time it changes size.
    const observer = new ResizeObserver(() => { box.scrollLeft = main.offsetLeft - (box.clientWidth - main.offsetWidth) / 2; });
    observer.observe(main.parentElement!);
    return () => observer.disconnect();
  }, [turn]);
  return <section className="case" aria-labelledby="on-show">
    <div className="case-glass"><div className="case-light" aria-hidden="true" /><div className="case-lamp" aria-hidden="true" />
      <div className="case-scroll" ref={scroller}><div className="case-set" key={turn}>{arrange(shown.items).map(({ item, main }) =>
        <a key={item.path} href={hrefOf(item)} className={main ? 'exhibit main' : 'exhibit'} title={title(item, config)}
          aria-label={`${title(item, config)}, ${kindLabel(item, config)}`}><Piece item={item} config={config} live /></a>)}</div></div></div>
    <div className="case-shelf" aria-hidden="true" />
    <div className="case-caption"><div role="status"><h2 id="on-show"><a href={folderHref(shown.path)}>{shown.title}</a></h2>
      <p>{shown.about || contents(shown.kinds)}</p></div>
      {collections.length > 1 && <button type="button" className="quiet" onClick={() => setTurn(turn + 1)}>Show me something else</button>}</div>
  </section>;
}

export function Home({ index, config, loose, search, onUnavailable, pageLink }: {
  index: IndexedCatalog; config: Config; loose: IndexedPage; search: React.ReactNode; onUnavailable: () => void;
  pageLink: (field: string, page: number) => string;
}) {
  const [home, setHome] = useState<HomePage>();
  useEffect(() => {
    let active = true;
    void index.request<HomePage>({ kind: 'home', caseCollection: config.site.caseCollection }).then(result => { if (active) setHome(result); }, () => { if (active) onUnavailable(); });
    return () => { active = false; };
  }, [index, config.site.caseCollection]);
  const shelves = home?.collections.filter(folder => folder.path !== '/').slice(0, SHELVES) || [];
  return <>
    <div className="room"><div className="wrap">
      <div className="welcome"><h1>What would you like to see or hear again?</h1>{search}</div>
      {home ? home.collections.length > 0 && <DisplayCase collections={home.collections} config={config} />
        : <div className="case-waiting" aria-hidden="true" />}
    </div></div>
    <div className="wrap">
      {shelves.map(folder => <section className="shelf" key={folder.path}>
        <div className="shelf-about"><h2><a href={folderHref(folder.path)}>{folder.title}</a></h2>
          {folder.about && <p>{folder.about}</p>}<p>{contents(folder.kinds)}</p></div>
        <div className="shelf-scroll"><ul className="shelf-items">{folder.items.slice(0, 5).map(item => <li key={item.path}>
          <a href={hrefOf(item)}><span className="shelf-stand"><Piece item={item} config={config} /></span>
            <span className="shelf-label"><strong>{title(item, config)}</strong><span>{kindLabel(item, config)}</span></span></a></li>)}</ul></div>
      </section>)}
      {!!home && home.total > shelves.length && <p className="more"><a href="#/collections">See all {home.total} collections</a></p>}
      {loose.total > 0 && <section className="loose"><h2>{shelves.length ? 'Not in a collection' : 'In this library'}</h2>
        <div className="grid">{loose.items.map(item => <ItemCard key={item.path} item={item} config={config} heading="h3" />)}</div>
        <Pages label="Results pages" page={loose.page} pages={loose.pages} link={page => pageLink('page', page)} /></section>}
      {!!home && !home.collections.length && <section className="loose"><h2>This library is empty</h2>
        <p>Files appear here once they have been added and indexed.</p></section>}
    </div>
  </>;
}
