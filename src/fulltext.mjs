// Builds a release-bound SQLite FTS5 index from selected descriptions ([VIT-21](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-21.md)).
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { catalogFingerprint } from './suggestions.mjs';
import { SQL, matchQuery, collectHits } from './fulltext-query.mjs';
import { writeObjects } from './object-index.mjs';
export { matchQuery } from './fulltext-query.mjs';

export function passages(text, includeTranscript = true) {
  if (typeof text !== 'string' || !text.trim()) return [];
  const marker = /(?:^|\n)\s*Transcript\s*\n/i.exec(text);
  const normal = marker ? text.slice(0, marker.index) : text;
  const transcript = marker && includeTranscript ? text.slice(marker.index + marker[0].length) : '';
  const result = [];
  function add(content, kind) {
    for (const paragraph of content.split(/\n\s*\n|\n(?=\d{1,2}:\d{2})/).map(value => value.trim()).filter(Boolean)) {
      const time = kind === 'transcript' && /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:\.\d+)?\s+/.exec(paragraph);
      const startMs = time ? ((Number(time[1] || 0) * 3600 + Number(time[2]) * 60 + Number(time[3])) * 1000) : null;
      for (let offset = 0; offset < paragraph.length; offset += 600)
        result.push({ kind, text: paragraph.slice(offset, offset + 600), startMs });
    }
  }
  add(normal, 'description');
  add(transcript, 'transcript');
  return result;
}

export async function buildFulltext(catalog, config, output, okf, objects) {
  const { DatabaseSync } = await import('node:sqlite').catch(() => { throw new Error('Full-text bake requires a Node version with node:sqlite'); });
  const path = resolve(output), temporary = path + '.' + randomUUID() + '.tmp';
  await mkdir(dirname(path), { recursive: true });
  const hash = await catalogFingerprint(catalog, config);
  const db = new DatabaseSync(temporary);
  let count = 0, built = false;
  try {
    db.exec(`PRAGMA journal_mode=DELETE;
      CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE passages(id INTEGER PRIMARY KEY, path TEXT NOT NULL, kind TEXT NOT NULL, start_ms INTEGER, text TEXT NOT NULL);
      CREATE VIRTUAL TABLE passages_fts USING fts5(text, content='passages', content_rowid='id', tokenize='unicode61 remove_diacritics 2');
      CREATE INDEX passages_path ON passages(path);`);
    const meta = db.prepare('INSERT INTO meta(key,value) VALUES (?,?)');
    meta.run('catalog_hash', hash);
    meta.run('format_version', '1');
    if (okf) for (const field of ['okfCommit', 'okfTree', 'inventoryScannedAt']) meta.run(field, okf[field]);
    if (objects) {
      meta.run('object_release', objects.releaseId);
      meta.run('object_format', '1');
    }
    const insert = db.prepare('INSERT INTO passages(path,kind,start_ms,text) VALUES (?,?,?,?)');
    const index = db.prepare('INSERT INTO passages_fts(rowid,text) VALUES (last_insert_rowid(),?)');
    const seen = new Set();
    db.exec('BEGIN');
    for (const item of catalog.items) {
      if (seen.has(item.path)) throw new Error('Duplicate full-text file path');
      seen.add(item.path);
      for (const passage of passages(item.description?.text, config.fullText?.transcripts === true)) {
        insert.run(item.path, passage.kind, passage.startMs, passage.text);
        index.run(passage.text);
        count++;
      }
    }
    if (objects) writeObjects(db, catalog, objects.groups, config, objects.labels);
    db.exec('COMMIT');
    db.exec('PRAGMA user_version=1; VACUUM;');
    if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('Full-text database failed integrity check');
    built = true;
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* no open transaction */ }
    throw error;
  } finally { db.close(); if (!built) await rm(temporary, { force: true }); }
  try {
    await rename(temporary, path);
    return { path, catalogHash: hash, passages: count, bytes: (await stat(path)).size };
  } catch (error) { await rm(temporary, { force: true }); throw error; }
}

export async function searchFulltext(path, catalogHash, query, limit = 10) {
  const match = matchQuery(query);
  if (!match) return [];
  const { DatabaseSync } = await import('node:sqlite').catch(() => { throw new Error('Full-text search requires a Node version with node:sqlite'); });
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    if (db.prepare('SELECT value FROM meta WHERE key=?').get('catalog_hash')?.value !== catalogHash)
      throw new Error('Full-text index does not match the catalog');
    return collectHits(db.prepare(SQL).all(match), limit);
  } finally { db.close(); }
}
