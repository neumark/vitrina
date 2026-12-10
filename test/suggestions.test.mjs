import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { buildSuggestions, suggest, validateSuggestions } from '../src/suggestions.mjs';

const config = { display: { title: 'title', tags: 'tags', browseDate: 'eventDate' } };

test('filename, tags and evidenced event date suggest files without transcript terms', async () => {
  const catalog = { version: 1, builtAt: '2026-12-10T00:00:00Z', items: [
    { path: '/family-events/árvíz 100%.mp4', metadata: { title: 'Family gathering', tags: ['Péter'], eventDate: '1988-06-19' }, description: { text: 'secret spoken words' } },
    { path: '/family-history/undated.jpg', metadata: { title: 'Portrait', tags: [] } },
  ] };
  const index = await buildSuggestions(catalog, config);
  await validateSuggestions(index, catalog, config);
  assert.equal(suggest(index, 'árvíz')[0].path, catalog.items[0].path);
  assert.equal(suggest(index, 'péter')[0].path, catalog.items[0].path);
  assert.equal(suggest(index, '1988')[0].path, catalog.items[0].path);
  assert.equal(suggest(index, '1988-06')[0].path, catalog.items[0].path);
  assert.deepEqual(suggest(index, 'secret'), []);
  assert.deepEqual(suggest(index, '2026'), []);
  await assert.rejects(validateSuggestions(index, { ...catalog, builtAt: '2026-12-11T00:00:00Z' }, config), /does not match/);
  await assert.rejects(validateSuggestions(index, catalog, { display: { title: 'different' } }), /does not match/);
  await assert.rejects(validateSuggestions({ ...index, entries: [['/other.mp4', 'Wrong'], ...index.entries.slice(1)] }, catalog, config), /Invalid suggestion entry/);
});

test('large catalog has measured bounded suggestions and artifact size', async () => {
  const catalog = { version: 1, builtAt: '2026-12-10T00:00:00Z', items: Array.from({ length: 50000 }, (_, i) => ({
    path: `/collection/video-${String(i).padStart(5, '0')}.mp4`,
    metadata: { title: `Video ${i}`, tags: ['family'], ...(i % 5 === 0 ? { eventDate: '2020' } : {}) },
  })) };
  const start = performance.now();
  const index = await buildSuggestions(catalog, config);
  const buildMs = performance.now() - start;
  const bytes = Buffer.byteLength(JSON.stringify(index));
  const queryStart = performance.now();
  const results = suggest(index, 'video 123', 8);
  const queryMs = performance.now() - queryStart;
  assert.ok(results.length <= 8 && results.length > 0);
  assert.ok(bytes < 30 * 1024 * 1024, `artifact ${bytes} bytes`);
  assert.ok(buildMs < 15000, `build ${buildMs}ms`);
  assert.ok(queryMs < 1000, `query ${queryMs}ms`);
  console.log(`50k suggestions: ${bytes} bytes, build ${buildMs.toFixed(0)}ms, query ${queryMs.toFixed(1)}ms`);
});
