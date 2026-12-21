// Objects that stand on the shelves: their shape says what kind of file they are ([VIT-60](../tickets/VIT-60.md)).
import React, { useEffect, useRef, useState } from 'react';
import { fileURL } from '../src/core.mjs';
import { extensionOf } from '../src/kinds.mjs';
import { title } from '../src/ui-model.ts';
import type { Config } from '../src/ui-model.ts';
import type { Collection, IndexedItem } from './indexed-catalog.ts';
import { contents, hrefOf, kind, kindLabel } from './presentation.ts';

// Colour and scene vary between files but stay the same for each one.
const hash = (path: string) => [...path].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)!) % 9973, 7);

const Play = () => <svg className="play" viewBox="0 0 46 46"><circle cx="23" cy="23" r="23" /><path d="M17 12l18 11-18 11z" /></svg>;
const scenes = [
  <><circle cx="112" cy="30" r="12" /><path d="M0 72l38-30 28 20 34-32 60 42v18H0z" /></>,
  <><circle cx="52" cy="26" r="11" /><path d="M0 64q40-26 80-6t80-8v40H0z" /></>,
  <><circle cx="122" cy="24" r="10" /><path d="M0 74h46V50l22-18 22 18v24h70v16H0z" /></>,
  <><circle cx="46" cy="30" r="13" /><path d="M0 70h84V28l28 36H88v6h72v20H0z" /></>,
];
const Scenery = ({ path }: { path: string }) => <svg className="scenery" viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice">{scenes[hash(path) % scenes.length]}</svg>;
const Cassette = () => <svg className="cassette" viewBox="0 0 160 102"><rect className="shell-colour" width="160" height="102" rx="7" />
  <rect className="label-colour" x="12" y="11" width="136" height="55" rx="3" /><rect className="ink" x="36" y="30" width="88" height="27" rx="13" />
  <circle className="paper" cx="50" cy="43.5" r="8" /><circle className="paper" cx="110" cy="43.5" r="8" /><path className="ink" d="M34 102l7-22h78l7 22z" /></svg>;
const Tree = () => <svg className="tree" viewBox="0 0 220 140"><rect className="paper" width="220" height="140" />
  <path className="line" d="M55 38v20h110V38M110 58v28M42 102V86h136v16M110 86v16" />
  <path className="shell-colour" d="M30 18h50v22H30zM140 18h50v22h-50z" /><path className="label-colour" d="M17 102h50v22H17zM85 102h50v22H85zM153 102h50v22h-50z" /></svg>;

/**
 * Decorative: whatever links to the file carries its name. Real media loads only with
 * `live` for the display case or visible collection cards.
 */
export function Piece({ item, config, live = false }: { item: IndexedItem; config: Config; live?: boolean }) {
  const [failed, setFailed] = useState(false);
  const found = kind(item.path), real = live && !failed;
  const shape = `piece ${found} tint-${(hash(item.path) >> 3) % 4}`;
  const url = real ? fileURL(item.path, config.libraryUrl) : '';
  const fail = () => setFailed(true);
  if (found === 'video') return <span className={shape} aria-hidden="true">
    {real ? <video src={url + '#t=0.5'} preload="metadata" muted playsInline tabIndex={-1} onError={fail} /> : <Scenery path={item.path} />}<Play /></span>;
  if (found === 'photo') return <span className={shape} aria-hidden="true"><span className="picture">
    {real ? <img src={url} alt="" decoding="async" onError={fail} /> : <Scenery path={item.path} />}</span></span>;
  if (found === 'audio') return <span className={shape} aria-hidden="true"><Cassette /></span>;
  if (found === 'tree') return <span className={shape} aria-hidden="true"><Tree /></span>;
  return <span className={shape} aria-hidden="true"><span className="sheet-title">{title(item, config)}</span>
    <span className="sheet-lines" /><span className="sheet-type">{extensionOf(item.path).slice(0, 5)}</span></span>;
}

export function ItemCard({ item, config, heading: Heading = 'h2' }: { item: IndexedItem; config: Config; heading?: 'h2' | 'h3' }) {
  const stand = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!['photo', 'video'].includes(kind(item.path))) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setVisible(true);
      observer.disconnect();
    });
    observer.observe(stand.current!);
    return () => observer.disconnect();
  }, [item.path]);
  return <article className="card"><div ref={stand} className="stand"><Piece item={item} config={config} live={visible} /></div>
    <div className="card-label"><Heading><a href={hrefOf(item)}>{title(item, config)}</a></Heading><p>{kindLabel(item, config)}</p></div></article>;
}

export function CollectionCell({ folder, config, href, heading: Heading = 'h3' }: { folder: Collection; config: Config; href: string; heading?: 'h2' | 'h3' }) {
  return <article className="card-cell folder-card"><div className="stand small">{folder.items.slice(0, 3).map(item => <Piece key={item.path} item={item} config={config} />)}</div>
    <div className="card-label"><Heading><a href={href}>{folder.title}</a></Heading><p>{contents(folder.kinds)}</p></div></article>;
}
