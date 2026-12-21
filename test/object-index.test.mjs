import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { buildFulltext } from '../src/fulltext.mjs';
import { queryObjects } from '../src/object-index.mjs';

test('a 5k-entry SQLite catalog bounds results and preserves a group when its default is missing', async t => {
  const root = await mkdtemp(join(tmpdir(), 'vitrina-object-index-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const file = join(root, 'index.sqlite'), started = performance.now();
  const primary = '/books/book.pdf', sibling = '/ebooks/corrected.epub';
  const items = Array.from({ length: 5000 }, (_, i) => ({
    path: `/collection-${i % 50}/file-${i}.pdf`, metadata: { title: `Title ${i}`, tags: ['document'] },
  })).concat([{ path: sibling, metadata: { title: 'The book', tags: ['book'] } }]);
  const groups = [{ id: 'my-book', members: [{ path: primary }, { path: sibling, label: 'EPUB' }] }];
  const config = { display: { filters: ['tags'] } };
  await buildFulltext({ items }, config, file, null, { groups, releaseId: 'fixture' });
  const built = performance.now();
  const db = new DatabaseSync(file, { readOnly: true });
  const adapter = { exec: ({ sql, bind }) => db.prepare(sql).all(...bind) };
  try {
    const request = { kind: 'page', folder: null, query: '', filters: [], page: 1 };
    const automatic = queryObjects(adapter, { kind: 'home' });
    const chosen = queryObjects(adapter, { kind: 'home', caseCollection: '/collection-49/' });
    assert.deepEqual(chosen.collections.slice(0, 6), automatic.collections);
    assert.equal(chosen.collections[6].path, '/collection-49/');
    assert.deepEqual(queryObjects(adapter, { kind: 'home', caseCollection: '/gone/' }), automatic);
    const all = queryObjects(adapter, request, config);
    assert.equal(all.total, 5001);
    assert.equal(all.items.length, 24);
    assert.equal(queryObjects(adapter, { ...request, filters: [['tags', 'book']] }, config).total, 1);
    assert.equal(queryObjects(adapter, { ...request, folder: '/' }, config).folders.length, 24);
    const match = queryObjects(adapter, { ...request, query: 'corrected' }, config);
    assert.deepEqual(queryObjects(adapter,{kind:'known',paths:[sibling,'/books/','/new.wav','/collection-49/file-4999.pdf']}).sort(),
      ['/books/','/collection-49/file-4999.pdf',sibling]);
    assert.equal(queryObjects(adapter,{kind:'suggest',query:'corr',folder:'/books/'}).at(0).objectId,'my-book');
    assert.equal(match.total, 1);
    assert.equal(match.items[0].objectId, 'my-book');
    const book = queryObjects(adapter, { kind: 'object', key: 'my-book' });
    assert.equal(book.browseFolder, '/books/');
    assert.equal(book.path, sibling);
    assert.equal(book.sequence, undefined);
    const folder = '/collection-0/';
    const first = queryObjects(adapter, { ...request, folder }).items;
    const second = queryObjects(adapter, { ...request, folder, page: 2 }).items;
    const detail = item => queryObjects(adapter, { kind: 'file', key: item.path }).sequence;
    assert.equal(detail(first[0]).previous, null);
    const boundary = detail(first[23]);
    assert.equal(boundary.position, 24);
    assert.equal(boundary.total, 100);
    assert.equal(boundary.next.path, second[0].path);
    assert.equal(detail(second[0]).previous.path, first[23].path);
    assert.equal(detail(queryObjects(adapter, { ...request, folder, page: 5 }).items.at(-1)).next, null);
    assert.equal(queryObjects(adapter, { kind: 'file', key: sibling }).objectId, 'my-book');
    t.diagnostic(`5001 entries: ${(await stat(file)).size} bytes, ${Math.round(built - started)}ms build, ${Math.round(performance.now() - built)}ms for catalog reads`);
  } finally { db.close(); }
});
