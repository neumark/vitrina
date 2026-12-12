// Synthetic proof of the committed OKF → SQLite → same-origin viewer archive path.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright';
import { buildInstallation } from '../src/build.mjs';
import { loadCatalog } from '../src/catalog.mjs';
import { frontmatter } from '../src/sources.mjs';

const root = await mkdtemp(join(tmpdir(), 'vitrina-viewer-proof-'));
const build = join(root, 'build'), deployed = join(root, 'deployed');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
let browser, server;
try {
  const note = `---
type: book
title: A Family History
resource: family-history.pdf
x-vitrina:
  id: family-history
  editions:
    - resource: alternate-name.epub
      label: EPUB
---

A synthetic description.`;
  await mkdir(join(root, 'library'));
  await writeFile(join(root, 'library/book.md'), note);
  git('init', '-q');
  git('add', 'library');
  git('-c', 'user.name=Vitrina proof', '-c', 'user.email=proof@example.invalid', 'commit', '-qm', 'Fixture');
  const commit = git('rev-parse', 'HEAD'), tree = git('rev-parse', `${commit}:library`);
  await writeFile(join(root, 'library/book.md'), note.replace('A Family History', 'Uncommitted title'));
  git('add', 'library');
  const { data: okf, body } = frontmatter(git('show', `${commit}:library/book.md`));
  assert.equal(okf.title, 'A Family History');
  assert.notEqual(git('write-tree'), git('rev-parse', `${commit}^{tree}`));

  await buildInstallation({ out: build });
  const archive = join(root, 'viewer.zip');
  const names = ['index.html', 'app.js', 'style.css', 'fulltext-worker.js', 'sqlite3.wasm', 'sqlite3.LICENSE.md', 'favicon-32.png'];
  await writeFile(join(build, 'manifest.json'), JSON.stringify({ version: 1, names }));
  execFileSync('zip', ['-q', archive, 'manifest.json', ...names], { cwd: build });
  const sha256 = digest(await readFile(archive));
  const staged = join(root, 'download.zip');
  await cp(archive, staged);
  assert.equal(digest(await readFile(staged)), sha256);
  assert.notEqual(digest(Buffer.concat([await readFile(staged), Buffer.of(0)])), sha256);
  await mkdir(deployed);
  execFileSync('unzip', ['-q', staged, '-d', deployed]);
  for (const name of names) assert.deepEqual(await readFile(join(deployed, name)), await readFile(join(build, name)));

  const paths = [okf.resource, ...okf['x-vitrina'].editions.map(edition => edition.resource)];
  const db = new DatabaseSync(join(deployed, 'catalog.sqlite'));
  try {
    db.exec(`PRAGMA user_version=1;
      CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE objects(id TEXT PRIMARY KEY, title TEXT NOT NULL);
      CREATE TABLE files(path TEXT PRIMARY KEY, object_id TEXT REFERENCES objects(id));
      CREATE VIRTUAL TABLE object_search USING fts5(id UNINDEXED, title, description, filenames);`);
    const meta = db.prepare('INSERT INTO meta VALUES (?,?)');
    for (const [key, value] of Object.entries({ okfCommit: commit, okfTree: tree, inventoryScannedAt: new Date().toISOString() })) meta.run(key, value);
    const id = okf['x-vitrina'].id;
    db.prepare('INSERT INTO objects VALUES (?,?)').run(id, okf.title);
    for (const path of paths) db.prepare('INSERT INTO files VALUES (?,?)').run('/' + path, id);
    db.prepare('INSERT INTO object_search VALUES (?,?,?,?)').run(id, okf.title, body, paths.join(' '));
    for (const query of ['family', 'alternate', 'synthetic'])
      assert.equal(db.prepare('SELECT id FROM object_search WHERE object_search MATCH ? LIMIT 20').get(query).id, id);
    assert.equal(db.prepare('SELECT id FROM object_search WHERE object_search MATCH ? LIMIT 20').get('nonexistent'), undefined);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM files WHERE object_id=?').get(id).count, 2);
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  } finally { db.close(); }

  // The actual compiled worker loads the shipped WASM from the same origin. It
  // rejects the incompatible prototype schema; the existing Apache loader is
  // exercised below independently, without implying a wired product fallback.
  await writeFile(join(deployed, 'probe.html'), '<!doctype html><title>Viewer release proof</title>');
  let wasmRequests = 0;
  server = createServer(async (req, res) => {
    if (req.url === '/listing/') {
      res.setHeader('content-type', 'text/html');
      return res.end(`<title>Index of /listing</title><h1>Index of /listing</h1><a href="../">Parent Directory</a>${paths.map(path => `<a href="${path}">${path}</a>`).join('')}`);
    }
    const path = resolve(deployed, '.' + req.url);
    if (!path.startsWith(deployed + '/')) return res.writeHead(404).end();
    try {
      const type = { '.js': 'text/javascript', '.html': 'text/html', '.wasm': 'application/wasm' }[extname(path)];
      if (type) res.setHeader('content-type', type);
      if (type === 'application/wasm') wasmRequests++;
      res.end(await readFile(path));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage();
  await page.goto(origin + '/probe.html');
  const incompatible = await page.evaluate(() => new Promise((resolve, reject) => {
    const worker = new Worker('/fulltext-worker.js', { type: 'module' });
    worker.onmessage = event => { worker.terminate(); resolve(event.data); };
    worker.onerror = reject;
    worker.postMessage({ id: 1, url: '/catalog.sqlite', catalogHash: 'fixture', query: 'family' });
  }));
  assert.equal(incompatible.error, 'Full-text search unavailable');
  assert.equal(wasmRequests, 1);
  const fallback = await loadCatalog({
    version: 1, site: { name: 'Proof', url: origin + '/probe.html' }, libraryUrl: origin + '/listing/',
    extensions: ['pdf', 'epub'], directorySources: [{ id: 'listing', type: 'apache', url: origin + '/listing/' }],
    inventory: 'listing',
  }, origin + '/config.json');
  assert.deepEqual(fallback.items.map(item => item.path).sort(), paths.map(path => '/' + path).sort());
  console.log('Pinned Git data, grouped SQLite FTS, ZIP integrity and same-origin Chrome WASM verified; Apache returns both files independently.');
} finally {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  await rm(root, { force: true, recursive: true });
}
