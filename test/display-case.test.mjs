// Collection, kind, transcript and theme contracts behind the redesigned viewer ([VIT-57](../tickets/VIT-57.md)).
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { buildInstallation } from '../src/build.mjs';
import { buildFulltext } from '../src/fulltext.mjs';
import { folderLabels } from '../src/folder-labels.mjs';
import { kindOf, kinds, kindSQL } from '../src/kinds.mjs';
import { queryObjects } from '../src/object-index.mjs';
import { checkConfig } from '../src/core.mjs';

const long = 'word '.repeat(300).trim();
const items = [
  { path: '/history/lake/talk.mp4', metadata: { title: 'A talk' }, description: { text: `Filmed at the harbour.\n\nTranscript\n\n0:01 We rowed the boat.\n\n1:02:03 ${long}` } },
  { path: '/history/lake/Boat.JPG', metadata: { title: 'The boat' } },
  { path: '/history/tree/family.ged', metadata: {} },
  { path: '/recipes/soup.pdf', metadata: { title: 'Soup' } },
  { path: '/note.txt', metadata: {} },
];
const labels = new Map([['/history/', { title: 'Family history', about: '' }], ['/history/lake/', { title: 'Summers at the lake', about: 'Old wooden house.' }]]);

async function open(t, catalog, options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'vitrina-display-'));
  const file = join(root, 'index.sqlite');
  await buildFulltext({ items: catalog }, { fullText: { transcripts: true } }, file, null, { groups: [], releaseId: 'fixture', labels: options.labels });
  if (options.old) { const db = new DatabaseSync(file); db.exec('DROP TABLE folder_labels'); db.close(); }
  const db = new DatabaseSync(file, { readOnly: true });
  t.after(async () => { db.close(); await rm(root, { recursive: true, force: true }); });
  return request => queryObjects({ exec: ({ sql, bind }) => db.prepare(sql).all(...bind) }, request);
}
const page = { kind: 'page', folder: null, query: '', filters: [], page: 1 };

test('file kinds agree between JavaScript and SQL', () => {
  const db = new DatabaseSync(':memory:');
  const statement = db.prepare(`SELECT ${kindSQL('path')} AS kind FROM (SELECT ? AS path)`);
  for (const path of ['/a.MP4', '/a.jpeg', '/a.heic', '/a.flac', '/a.ged', '/a.pdf', '/a', '/mp4', '/b.mp4/readme'])
    assert.equal(statement.get(path).kind, kindOf(path), path);
  assert.deepEqual(kinds, ['video', 'photo', 'audio', 'tree', 'document']);
  db.close();
});

test('collections group by top folder and report kinds, names and preview items', async t => {
  const query = await open(t, items, { labels });
  const result = query({ kind: 'collections', query: '', page: 1 });
  assert.deepEqual(result.groups.map(group => [group.title, group.collections.map(folder => folder.title)]), [['Family history', ['Summers at the lake', 'tree']], ['', ['recipes']]]);
  const lake = result.groups[0].collections[0];
  assert.deepEqual(lake.kinds, { video: 1, photo: 1 });
  assert.equal(lake.about, 'Old wooden house.');
  assert.deepEqual(lake.items.map(item => item.path), ['/history/lake/talk.mp4', '/history/lake/Boat.JPG']);
  assert.equal(lake.items[0].description, undefined, 'previews must not carry whole descriptions');
  assert.deepEqual([result.total, result.loose], [3, 1]);
  assert.equal(query({ kind: 'collections', query: 'LÁKE', page: 1 }).total, 1);
  assert.equal(query({ kind: 'collections', query: 'family history', page: 1 }).total, 2);
  assert.equal(query({ kind: 'collections', query: '%', page: 1 }).total, 0);
  const home = query({ kind: 'home' });
  assert.equal(home.collections[0].path, '/history/lake/');
  assert.equal(home.total, 3);
});

test('collections are paged', async t => {
  const query = await open(t, Array.from({ length: 60 }, (_, i) => ({ path: `/set-${i}/a.jpg`, metadata: {} })));
  const last = query({ kind: 'collections', query: '', page: 9 });
  assert.deepEqual([last.page, last.pages, last.total, last.groups[0].collections.length], [2, 2, 60, 12]);
  assert.equal(query({ kind: 'home' }).collections.length, 6);
});

test('a release without folder labels falls back to folder names', async t => {
  const query = await open(t, items, { labels, old: true });
  assert.equal(query({ kind: 'collections', query: '', page: 1 }).groups[0].title, 'history');
  const lake = query({ ...page, folder: '/history/lake/' });
  assert.equal(lake.folder.title, 'lake');
  assert.deepEqual(lake.trail.map(folder => folder.title), ['history', 'lake']);
});

test('folder titles and introductions come from index.md', () => {
  const files = { '/index.md': '---\ntitle: Root\n---\n', '/history/index.md': '# Family *history*\n\nStories we were told.\n\n- [Lake](lake/)', '/plain/index.md': '- [A](a.md)', '/plain/a.md': '# Not a folder' };
  const found = folderLabels({ paths: Object.keys(files), read: path => Buffer.from(files[path]) });
  assert.deepEqual([...found], [['/history/', { title: 'Family history', about: 'Stories we were told.' }]]);
});

test('the kind filter narrows a folder without changing the counts offered', async t => {
  const query = await open(t, items);
  const photos = query({ ...page, folder: '/history/lake/', type: 'photo' });
  assert.deepEqual([photos.total, photos.kinds], [1, { video: 1, photo: 1 }]);
  assert.equal(query({ ...page, type: "photo' OR 1=1" }).total, items.length, 'an unknown kind is ignored');
});

test('transcript lines keep their order, times and full text', async t => {
  const query = await open(t, items);
  const lines = query({ kind: 'transcript', path: '/history/lake/talk.mp4' });
  assert.deepEqual(lines, [{ startMs: 1000, text: 'We rowed the boat.' }, { startMs: 3723000, text: long }]);
  assert.deepEqual(query({ kind: 'transcript', path: '/note.txt' }), []);
});

test('spoken and written filters search different text', async t => {
  const query = await open(t, items);
  const paths = (words, within) => query({ ...page, query: words, within }).items.map(item => item.path).sort();
  assert.deepEqual(paths('boat'), ['/history/lake/Boat.JPG', '/history/lake/talk.mp4']);
  assert.deepEqual(paths('boat', 'spoken'), ['/history/lake/talk.mp4']);
  assert.deepEqual(paths('boat', 'written'), ['/history/lake/Boat.JPG']);
  assert.deepEqual(paths('harbour', 'spoken'), []);
  assert.equal(query({ ...page, query: 'boat', within: 'spoken' }).items[0].hit.snippet, '0:01 We rowed the \u0002boat\u0003.');
});

test('the stylesheet carries its typeface and loads nothing from elsewhere', async t => {
  const out = await mkdtemp(join(tmpdir(), 'vitrina-style-'));
  t.after(() => rm(out, { recursive: true, force: true }));
  await buildInstallation({ configPath: 'examples/demo/config.json', out });
  const css = await readFile(join(out, 'style.css'), 'utf8');
  assert.match(css, /data:font\/woff2;base64,/);
  assert.match(css, /SIL OPEN FONT LICENSE Version 1\.1/);
  const loaded = [...css.matchAll(/url\(\s*["']?([^"')\s]{1,40})/g)].map(match => match[1]);
  assert.ok(loaded.length >= 2);
  for (const url of loaded) assert.match(url, /^data:/);
  assert.doesNotMatch(css, /@import/);
});

test('both default palettes are the ones the contrast check assumes, and overrides are still checked', async () => {
  const [css, core] = await Promise.all(['web/style.css', 'src/core.mjs'].map(path => readFile(path, 'utf8')));
  const blocks = [...css.matchAll(/:root(?:\[data-theme="dark"\])? \{\n([\s\S]*?)\n\}/g)].slice(0, 2).map(match => match[1]);
  const defaults = [...core.matchAll(/\{ background: '(#\w{6})', text: '(#\w{6})', accent: '(#\w{6})' \}/g)];
  assert.equal(defaults.length, 2);
  defaults.forEach((match, mode) => ['background', 'text', 'accent'].forEach((name, index) =>
    assert.match(blocks[mode], new RegExp(`--${name}: ${match[index + 1]};`))));
  const config = JSON.parse(await readFile('examples/demo/config.json', 'utf8'));
  const colours = value => checkConfig({ ...config, site: { ...config.site, colors: value } });
  colours(undefined);
  colours({ dark: { accent: '#ffd28a' } });
  assert.throws(() => colours({ accent: '#c9d6d2' }), /Insufficient light theme contrast/);
});
