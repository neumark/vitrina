import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { performance } from 'node:perf_hooks';
import { buildFulltext, matchQuery, passages, searchFulltext } from '../src/fulltext.mjs';

const config = { display: { title: 'title', tags: 'tags' }, fullText: { transcripts: true } };
const catalog = { version: 1, builtAt: '2026-12-10T00:00:00Z', items: [
  { path: '/family/clip.mp4', metadata: { title: 'Family clip' }, description: { text: 'Family notes.\n\nTranscript\n\n00:01 Hello family\n00:02 A second sentence' } },
  { path: '/family/notes.pdf', metadata: { title: 'Notes' }, description: { text: 'Written family history.' } },
] };

test('passages keep supplied timecodes and exclude transcript when not opted in', () => {
  assert.equal(passages(catalog.items[0].description.text, false).length, 1);
  assert.equal(passages(catalog.items[0].description.text, true).find(p => p.kind === 'transcript').startMs, 1000);
  assert.equal(matchQuery('hello" OR secret'), '"hello" AND "OR" AND "secret"');
});

test('SQLite FTS5 finds transcript snippets, deduplicates files and rejects stale catalogs', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vitrina-fulltext-'));
  const db = join(dir, 'fulltext.sqlite');
  const built = await buildFulltext(catalog, config, db);
  assert.equal(built.passages, 4);
  const hits = await searchFulltext(db, built.catalogHash, 'hello family');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].path, '/family/clip.mp4');
  assert.equal(hits[0].kind, 'transcript');
  assert.equal(hits[0].startMs, 1000);
  assert.match(hits[0].snippet, /Hello family/);
  assert.doesNotMatch(hits[0].snippet, /<script/);
  await assert.rejects(searchFulltext(db, 'stale-hash', 'hello'), /does not match/);
  assert.deepEqual(await searchFulltext(db, built.catalogHash, 'orphan'), []);
  const noTranscript = await buildFulltext(catalog, { ...config, fullText: { transcripts: false } }, join(dir, 'no-transcript.sqlite'));
  assert.deepEqual(await searchFulltext(noTranscript.path, noTranscript.catalogHash, 'hello'), []);
});

test('5k-passage build and query cost is measured against plain JSON', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vitrina-fulltext-large-'));
  const large = { ...catalog, items: Array.from({ length: 5000 }, (_, i) => ({
    path: `/collection/video-${i}.mp4`, metadata: { title: `Video ${i}` },
    description: { text: `Transcript\n\n00:01 Family memory number ${i} about the gathering.` },
  })) };
  const start = performance.now();
  const built = await buildFulltext(large, config, join(dir, 'fulltext.sqlite'));
  const buildMs = performance.now() - start;
  const queryStart = performance.now();
  const hits = await searchFulltext(built.path, built.catalogHash, 'memory number 42');
  const queryMs = performance.now() - queryStart;
  const jsonBytes = Buffer.byteLength(JSON.stringify(large.items.map(item => item.description.text)));
  assert.ok(hits.length > 0 && hits.length <= 10);
  assert.ok(built.bytes < 20 * 1024 * 1024);
  assert.ok(buildMs < 15000 && queryMs < 1000);
  console.log(`5k passages: SQLite ${built.bytes} bytes vs JSON ${jsonBytes} bytes, build ${buildMs.toFixed(0)}ms, query ${queryMs.toFixed(1)}ms`);
});
