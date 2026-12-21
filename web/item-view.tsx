// One file: player, transcript, notes and plain-language details ([VIT-63](../tickets/VIT-63.md)).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { fileURL } from '../src/core.mjs';
import { sanitize } from '../src/descriptions.mjs';
import { text, title } from '../src/ui-model.ts';
import type { Config } from '../src/ui-model.ts';
import { ViewerBoundary, viewerFor } from './file-viewers.tsx';
import { objectHref } from './indexed-catalog.ts';
import type { IndexedCatalog, IndexedItem, TranscriptLine } from './indexed-catalog.ts';
import { BreadcrumbNav } from './navigation.tsx';
import { clock, fieldLabel, hrefOf, kind, kindLabel } from './presentation.ts';

/** The transcript has its own panel, so the notes stop where it starts. */
function withoutTranscript(html: string): string {
  const holder = document.createElement('template');
  holder.innerHTML = html;
  const heading = [...holder.content.children].find(element => /^H[1-6]$/.test(element.tagName) && /^\s*transcript\s*$/i.test(element.textContent || ''));
  if (!heading) return html;
  while (heading.nextSibling) heading.nextSibling.remove();
  heading.remove();
  return holder.innerHTML;
}

function Transcript({ lines, player }: { lines: TranscriptLine[]; player: React.RefObject<HTMLDivElement | null> }) {
  const [time, setTime] = useState(-1);
  useEffect(() => {
    const container = player.current;
    // Media events do not bubble; listening while they are captured covers whichever element plays.
    const follow = (event: Event) => setTime((event.target as HTMLMediaElement).currentTime * 1000);
    container?.addEventListener('timeupdate', follow, true);
    container?.addEventListener('seeked', follow, true);
    return () => { container?.removeEventListener('timeupdate', follow, true); container?.removeEventListener('seeked', follow, true); };
  }, [player]);
  const current = lines.reduce((found, line, index) => line.startMs !== null && line.startMs <= time + 50 ? index : found, -1);
  function play(startMs: number) {
    const media = player.current?.querySelector<HTMLMediaElement>('video,audio');
    if (!media) return;
    media.currentTime = startMs / 1000;
    setTime(startMs);
    void media.play().catch(() => { /* the browser may refuse; the position is still set */ });
  }
  return <section className="transcript" aria-labelledby="transcript-heading"><h2 id="transcript-heading">Transcript</h2>
    <p>Choose a line to play from there.</p>
    <ol tabIndex={0} aria-labelledby="transcript-heading">{lines.map((line, index) => <li key={index}>{line.startMs === null ? <p>{line.text}</p>
      : <button type="button" aria-current={index === current ? 'true' : undefined} onClick={() => play(line.startMs!)}>
        <time>{clock(line.startMs)}</time><span>{line.text}</span></button>}</li>)}</ol></section>;
}

export function ItemView({ index, item, config, onStatus, onUnavailable, seekSeconds }: {
  index: IndexedCatalog; item: IndexedItem | undefined; config: Config; onStatus: (value: string) => void; onUnavailable: () => void; seekSeconds?: number;
}) {
  const [mediaError, setMediaError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const player = useRef<HTMLDivElement>(null);
  const playable = !!item && ['video', 'audio'].includes(kind(item.path));
  useEffect(() => {
    if (!item || !playable) return;
    let active = true;
    void index.request<TranscriptLine[]>({ kind: 'transcript', path: item.path })
      .then(found => { if (active) setLines(found); }, () => { if (active) onUnavailable(); });
    return () => { active = false; };
  }, [index, item?.path]);
  const notes = useMemo(() => {
    if (!item?.description) return '';
    const html = sanitize(item.description.html, new URL(item.description.source, location.origin).href);
    return lines.length ? withoutTranscript(html) : html;
  }, [item, lines]);
  if (!item) return <div className="wrap nothing"><h1>File not found</h1><p>It may have moved, or the link may be old.</p><a href="#/">Browse collection</a></div>;
  const url = fileURL(item.path, config.libraryUrl);
  const summaryField = config.display?.summary || 'summary', summary = text(item.metadata[summaryField]);
  const details = Object.entries(item.metadata).filter(([field, value]) => ![config.display?.title || 'title', summaryField].includes(field) && text(value));
  const Viewer = viewerFor(item.path);
  const sequence = item.sequence;
  const onError = () => setMediaError(true);
  return <div className="wrap">
    <BreadcrumbNav path={item.browseFolder || item.path} isFile={!item.browseFolder} trail={item.trail} current={item.browseFolder ? undefined : title(item, config)} />
    {sequence && <nav className="item-sequence" aria-label="Items in this collection">
      {sequence.previous && <a rel="prev" href={hrefOf(sequence.previous)}><span aria-hidden="true">←</span> Back</a>}
      <span className="muted">{sequence.position} of {sequence.total}</span>
      {sequence.next && <a rel="next" href={hrefOf(sequence.next)}>Forward <span aria-hidden="true">→</span></a>}
    </nav>}
    <div className={lines.length ? 'item with-transcript' : 'item'}><div className="item-main">
      {Viewer && <div className="media" ref={player}><ViewerBoundary onError={onError}>
        <Viewer url={url} title={title(item, config)} onError={onError} seekSeconds={seekSeconds} />
      </ViewerBoundary></div>}
      <p id="media-error" className="notice" hidden={!mediaError} role="status">This file is unavailable or your browser cannot play it. Try opening or downloading it.</p>
      <header className="item-heading"><h1>{title(item, config)}</h1><p>{kindLabel(item, config)}</p></header>
      {item.objectId && item.editions && <nav className="choices" aria-label="Available editions"><ul>{item.editions.map(edition =>
        <li key={edition.path}><a href={objectHref(item.objectId!, edition.path)} aria-current={edition.path === item.path ? 'true' : undefined}>
          {edition.label || edition.path.split('/').pop()}</a></li>)}</ul></nav>}
      {summary && <p className="summary">{summary}</p>}
      <div className="actions"><a className="button" href={url} target="_blank" rel="noopener">Open file</a><a className="button quiet" href={url} download>Download</a>
        <button type="button" id="copy-link" className="quiet" onClick={async () => {
          const link = new URL(location.href);
          if (config.site.basePath) link.pathname = config.site.basePath + 'index.html';
          try { await navigator.clipboard.writeText(link.href); setCopied(true); }
          catch { onStatus(`Copy this link to share the file: ${link.href}`); }
        }}>{copied ? 'Link copied' : 'Copy link'}</button></div>
      <section className="description">{notes ? <div dangerouslySetInnerHTML={{ __html: notes }} />
        : !summary && !lines.length && <p className="muted">No description yet.</p>}</section>
    </div>
    {lines.length > 0 && <Transcript key={item.path} lines={lines} player={player} />}</div>
    <section className="details" aria-labelledby="details-heading"><h2 id="details-heading">About this file</h2><dl>
      {details.map(([field, value]) => <div key={field}><dt>{fieldLabel(field)}</dt><dd>{text(value)}</dd></div>)}
      <div><dt>Stored at</dt><dd>{item.path}</dd></div></dl></section>
  </div>;
}
