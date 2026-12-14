// Nonblocking physical folder overlay and submission ([VIT-62](../tickets/VIT-62.md), [VIT-50](../tickets/VIT-50.md), [VIT-51](../tickets/VIT-51.md)).
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fileURL } from '../src/core.mjs';
import { eligible, excluded } from '../src/sources.mjs';
import { batchId, batchStatus, boundedText, children, validPath, validateBatch } from '../src/incoming.mjs';
import { folderHref } from '../src/browse.mjs';
import type { Config } from '../src/ui-model.ts';
import type { IndexedCatalog } from './indexed-catalog.ts';
import { fileSize, plural } from './presentation.ts';
import { selection, submit } from './transfer.mjs';

function Upload({ queue, path, submitted, actions }: { queue: string; path: string; submitted: (id:string) => void; actions: HTMLElement | null }) {
  const [open, toggle] = useState(false);
  const [batch, choose] = useState<ReturnType<typeof selection>>();
  const [message, report] = useState('');
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  function select(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    choose(undefined);
    try {
      choose(selection(files));
      report('');
    } catch (e) {
      report(`Nothing submitted. ${(e as Error).message}`);
    }
  }
  async function start() {
    if (!batch || busy) return;
    const current = (controller.current = new AbortController());
    setBusy(true);
    report('Preparing files…');
    try {
      await submit(queue, batch, current.signal, report);
      report('Submitted · Pending processing');
      choose(undefined);
      submitted(batch.manifest.batchId);
    } catch (e) {
      report(
        batch.committing
          ? 'Confirmation uncertain. Retry to check this batch.'
          : current.signal.aborted
            ? 'Cancelled before submission.'
            : `${(e as Error).message}. Retry when ready.`,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {actions &&
        createPortal(
          <button type="button" aria-expanded={open} aria-controls="upload" onClick={() => toggle(!open)}>
            Add files
          </button>,
          actions,
        )}
      <section id="upload" className="wrap" aria-labelledby="upload-heading" hidden={!open}>
        <div className="upload">
          <h2 id="upload-heading">Add files</h2>
          <p>
            They go to <strong>{path}incoming/</strong> and appear in the library once they have been processed. Empty
            folders are not included.
          </p>
          <fieldset disabled={busy || batch?.committing}>
            <label className="button">
              Choose files
              <input type="file" multiple onChange={select} />
            </label>
            {'webkitdirectory' in document.createElement('input') ? (
              <label className="button quiet">
                Choose a folder
                <input
                  type="file"
                  multiple
                  ref={(node) => {
                    node?.setAttribute('webkitdirectory', '');
                  }}
                  onChange={select}
                />
              </label>
            ) : (
              <p>This browser cannot select a folder. Choose individual files.</p>
            )}
          </fieldset>
          {batch && (
            <>
              <p>
                {plural(batch.manifest.files.length, 'file')},{' '}
                {fileSize(batch.manifest.files.reduce((sum: number, file: { bytes: number }) => sum + file.bytes, 0))}
              </p>
              <ul className="file-list">
                {batch.manifest.files.map((file: { path: string; bytes: number }) => (
                  <li key={file.path}>
                    <span>{file.path}</span> <span>{fileSize(file.bytes)}</span>
                  </li>
                ))}
              </ul>
              <div className="actions">
                <button type="button" disabled={busy} onClick={start}>
                  {batch.owned ? 'Retry' : 'Upload'}
                </button>
                {!batch.committing && (
                  <button type="button" className="quiet" onClick={() => (busy ? controller.current?.abort() : choose(undefined))}>
                    Cancel
                  </button>
                )}
              </div>
            </>
          )}
          <p role="status">{message}</p>
        </div>
      </section>
    </>
  );
}

type Props = { config: Config; path: string; index: IndexedCatalog | null; onFailure: () => void; children: React.ReactNode; actions: HTMLElement | null };
type Pending = { name: string; status: string; paths: string[] };
export function Directory(props: Props) {
  const { path, config } = props;
  if (
    !path.startsWith('/') ||
    !path.endsWith('/') ||
    (path !== '/' && (!validPath(path.slice(1, -1)) || excluded(path, config)))
  )
    return <>{props.children}<p className="wrap">Invalid directory</p></>;
  const url = path === '/' ? config.libraryUrl : fileURL(path.slice(0, -1), config.libraryUrl) + '/';
  if (new URL(url).origin !== location.origin) return props.children;
  if (!config.uploads && !config.directorySources?.some((source) => source.type === 'apache')) return props.children;
  return <Listing {...props} url={url} />;
}

function Listing({ config, path, url, index, onFailure, actions, children: indexedView }: Props & { url: string }) {
  const [extra, setExtra] = useState<string[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [error, setError] = useState('');
  const [queueError, setQueueError] = useState('');
  const [page, setPage] = useState(0);
  const [shown, setShown] = useState(48);
  const [published, setPublished] = useState(false);
  const [more, setMore] = useState(false);
  const [recent, setRecent] = useState('');
  const queue = url + 'incoming/';
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function read(target: string, optional = false, listing = false) {
      const r = await fetch(target, {
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      });
      if (optional && r.status === 404) {
        await r.body?.cancel();
        return null;
      }
      return boundedText(r, listing ? 10 * 2 ** 20 : undefined);
    }
    async function directory() {
      const names = children(await read(url, false, true), url);
      const paths = names
        .map((name) => path + name)
        .filter((p) =>
          p.endsWith('/') ? validPath(p.slice(1, -1)) && !excluded(p, config) : eligible(p, config),
        );
      const known = new Set<string>();
      if (index)
        for (let i = 0; i < paths.length; i += 200) {
          if (signal.aborted) return;
          const found = await index
            .request<string[]>({ kind: 'known', paths: paths.slice(i, i + 200) })
            .catch(() => {
              if (!signal.aborted) onFailure();
              return [];
            });
          for (const p of found) known.add(p);
        }
      if (!signal.aborted) {
        setExtra(paths.filter((p) => !known.has(p)));
        setError('');
      }
    }
    async function incoming() {
      const html = await read(queue, true, true);
      const entries = html ? children(html, queue) : [];
      const position = entries.indexOf(recent + '/');
      if (position > 0) entries.unshift(...entries.splice(position,1));
      const rows: Pending[] = [];
      let updated = false;
      for (const name of entries.slice(page * 12, page * 12 + 12)) {
        if (signal.aborted) return;
        const id = name.slice(0, -1);
        if (!name.endsWith('/') || !batchId.test(id)) {
          rows.push({ name, status: 'Unmanaged · needs review', paths: [] });
          continue;
        }
        try {
          const ready = await read(queue + name + 'ready.json', true);
          if (!ready) continue;
          const files = validateBatch(JSON.parse(ready), id);
          const status = await read(queue + name + 'status.json', true);
          const summary = status && JSON.parse(status);
          const state = summary ? batchStatus(summary, id) : 'Pending processing';
          if (state === 'published') {
            if (index?.pointer.releaseId !== summary.releaseId) updated = true;
            continue;
          }
          rows.push({ name: id, status: state, paths: files.map((file: { path: string }) => file.path) });
        } catch {
          rows.push({ name: id, status: 'Batch summary unavailable', paths: [] });
        }
      }
      if (!signal.aborted) {
        setPending(rows);
        setPublished(updated);
        setMore(entries.length > (page + 1) * 12);
        setQueueError('');
      }
    }
    void directory().catch(() => {
      if (!signal.aborted) setError('Directory listing unavailable or incomplete.');
    });
    void incoming().catch(() => {
      if (!signal.aborted) setQueueError('Pending uploads unavailable or incomplete.');
    });
    return () => controller.abort();
  }, [url, index, recent, page]);
  return (
    <>
      {config.uploads && (
        <Upload
          path={path}
          queue={queue}
          actions={actions}
          submitted={(id) => {
            setPage(0);
            setRecent(id);
          }}
        />
      )}
      {indexedView}
      <div className="wrap overlay">
      {error && <p role="status" className="notice">{error}</p>}
      {!!extra.length && (
        <section>
          <h2>{index ? 'Not yet indexed' : 'Directory listing'}</h2>
          {index && <p>These are new. You can open them now, but search won’t find them yet.</p>}
          <ul className="file-list">
            {extra.slice(0, shown).map((p) => (
              <li key={p}>
                <a href={p.endsWith('/') ? folderHref(p) : fileURL(p, config.libraryUrl)}>
                  {p.slice(path.length)}
                </a>
              </li>
            ))}
          </ul>
          {extra.length > shown && <button type="button" className="quiet" onClick={() => setShown(shown + 48)}>Show more files</button>}
        </section>
      )}
      {published && config.site.basePath && (
        <p className="notice">
          Uploads published. <a href={config.site.basePath + 'index.html' + location.hash}>Open current library</a>
        </p>
      )}
      {queueError && <p role="status" className="notice">{queueError}</p>}
      {(pending.length > 0 || more || page > 0) && (
        <section className="pending">
          <h2>Pending processing</h2>
          {pending.map((row) => (
            <details key={row.name} open={row.paths.length <= 5}>
              <summary>
                {row.status} · {row.paths.length ? `${row.paths.length} ${row.paths.length===1?'file':'files'}` : row.name}
              </summary>
              <ul>
                {row.paths.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </details>
          ))}
          {page > 0 && <button type="button" className="quiet" onClick={() => setPage(page - 1)}>Previous batches</button>}
          {more && <button type="button" className="quiet" onClick={() => setPage(page + 1)}>More batches</button>}
        </section>
      )}
      </div>
    </>
  );
}
