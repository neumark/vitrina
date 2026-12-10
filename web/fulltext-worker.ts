// Lazy, read-only browser SQLite search worker ([VIT-21](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-21.md)).
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { SQL, matchQuery, collectHits } from '../src/fulltext-query.mjs';

type SearchRequest = { id: number; url: string; catalogHash: string; query: string };
const worker = self as unknown as DedicatedWorkerGlobalScope;
let active: { url: string; hash: string; db: any } | null = null;
let sqlitePromise: ReturnType<typeof sqlite3InitModule> | null = null;

async function database(url: string, hash: string) {
  if (active?.url === url && active.hash === hash) return active.db;
  if (new URL(url, worker.location.href).origin !== worker.location.origin) throw new Error('Cross-origin full-text database');
  const response = await fetch(url, { credentials: 'same-origin' });
  if (!response.ok || Number(response.headers.get('content-length') || 0) > 64 * 1024 * 1024) throw new Error('Full-text database unavailable');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > 64 * 1024 * 1024) throw new Error('Full-text database too large');
  const sqlite3 = await (sqlitePromise ||= sqlite3InitModule());
  const pointer = sqlite3.wasm.allocFromTypedArray(bytes);
  const db = new sqlite3.oo1.DB();
  try {
    db.checkRc(sqlite3.capi.sqlite3_deserialize(db.pointer!, 'main', pointer, bytes.length, bytes.length, sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE));
    if (db.selectValue('SELECT value FROM meta WHERE key=?', 'catalog_hash') !== hash) throw new Error('Full-text release mismatch');
    db.exec('PRAGMA query_only=ON');
  } catch (error) { db.close(); throw error; }
  active?.db.close();
  active = { url, hash, db };
  return db;
}

worker.addEventListener('message', async (event: MessageEvent<SearchRequest>) => {
  const { id, url, catalogHash, query } = event.data;
  try {
    const match = matchQuery(query);
    if (!match) { worker.postMessage({ id, results: [] }); return; }
    const db = await database(url, catalogHash);
    const rows = db.exec({ sql: SQL, bind: [match], rowMode: 'object', returnValue: 'resultRows' });
    worker.postMessage({ id, results: collectHits(rows, 20) });
  } catch { worker.postMessage({ id, error: 'Full-text search unavailable' }); }
});
