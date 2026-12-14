// Real viewer + disposable filesystem DAV origin + cron ([VIT-55](../tickets/VIT-55.md)).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { link, mkdir, mkdtemp, readFile, readdir, rm, unlink, writeFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright';
import { buildInstallation } from '../src/build.mjs';
import { buildIndex } from '../src/indexer.mjs';
import { deploy } from '../src/deploy.mjs';
import { processIncoming } from '../src/process-incoming.mjs';

const root = await mkdtemp(join(tmpdir(), 'incoming-browser-'));
const storage = join(root, 'storage'),
  dist = join(root, 'dist'),
  configPath = join(root, 'config.json');
const requests = [];
function target(input) {
  const path = resolve(storage, '.' + decodeURIComponent(new URL(input, 'http://localhost').pathname));
  if (path !== storage && !path.startsWith(storage + sep)) throw new Error('Invalid path');
  return path;
}
const server = createServer(async (req, res) => {
  try {
    requests.push(req.method + ' ' + req.url);
    const file = target(req.url);
    if (req.method === 'MKCOL') {
      await mkdir(file);
      return res.writeHead(201).end();
    }
    if (req.method === 'PUT' && req.headers['if-none-match'] === '*') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      await writeFile(file, Buffer.concat(chunks), { flag: 'wx' });
      return res.writeHead(201).end();
    }
    if (req.method === 'MOVE' && req.headers.overwrite === 'F') {
      await link(file, target(req.headers.destination));
      await unlink(file);
      return res.writeHead(201).end();
    }
    if (req.url.endsWith('/')) {
      const entries = await readdir(file, { withFileTypes: true });
      return res.end(
        '<title>Index of /</title>' +
          entries
            .map((e) => `<a href="${encodeURIComponent(e.name)}${e.isDirectory() ? '/' : ''}">entry</a>`)
            .join(''),
      );
    }
    const data = await readFile(file);
    res.setHeader(
      'content-type',
      {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.wasm': 'application/wasm',
        '.css': 'text/css',
        '.json': 'application/json',
      }[extname(file)] || 'application/octet-stream',
    );
    res.end(data);
  } catch (e) {
    res.writeHead(e.code === 'EEXIST' ? 405 : 404).end();
  }
});
let browser;
try {
  const config = {
    version: 1,
    site: { basePath: '/vitrina/', name: 'Synthetic' },
    libraryUrl: '/',
    uploads: true,
    directorySources: [{ type: 'apache', id: 'storage', url: '/' }],
    inventory: 'storage',
    operator: { storage: { type: 'local', root: 'storage' } },
  };
  const audio = await readFile('examples/demo/welcome.wav');
  await mkdir(join(storage, 'Trips'), { recursive: true });
  await mkdir(join(root, 'library'));
  await writeFile(join(root, 'library/index.md'), '# Migrated library\n\n- [Start](existing.wav.md)\n');
  await writeFile(
    join(root, 'library/existing.wav.md'),
    '---\ntype: audio\nresource: existing.wav\ntitle: Existing recording\n---\n\nNotes from the archive.',
  );
  await writeFile(join(storage, 'existing.wav'), audio);
  await writeFile(join(storage, 'Trips/first.wav'), audio);
  await writeFile(configPath, JSON.stringify(config));
  for (const args of [
    ['init', '-q'],
    ['config', 'user.name', 'Test'],
    ['config', 'user.email', 'test@example.invalid'],
    ['add', 'library'],
    ['commit', '-qm', 'Initial migration'],
  ])
    execFileSync('git', args, { cwd: root });
  await buildInstallation({ configPath, out: dist });
  await buildIndex(configPath, join(dist, 'data'), { committedOKF: true });
  await deploy(configPath, dist, { apply: true, activate: true });
  await writeFile(join(storage, 'outside.wav'), audio);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const origin = `http://127.0.0.1:${server.address().port}`,
    entry = origin + '/vitrina/index.html';
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  await page.addInitScript(() => {
    const NativeWorker = Worker;
    window.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args);
        window.testWorker = this;
      }
    };
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let release;
  const blocked = new Promise((done) => {
    release = done;
  });
  await page.route(origin + '/', async (route) => {
    await blocked;
    await route.continue().catch(() => {});
  });
  await page.goto(entry);
  await page.locator('.card').getByText('Existing recording', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Add files', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByLabel('Choose a folder', { exact: true }).waitFor();
  await page.locator('.shelf').getByRole('link', { name: 'Trips' }).click();
  await page.getByText('first.wav', { exact: true }).waitFor();
  release();
  await page.unroute(origin + '/');
  const folder = join(root, 'Summer 100%');
  await mkdir(join(folder, 'Day 1'), { recursive: true });
  await writeFile(join(folder, 'Day 1/arrival.wav'), audio);
  await writeFile(join(folder, 'last.wav'), audio);
  async function send(label, files, expected) {
    await page.getByRole('button', { name: 'Add files', exact: true }).click();
    await page.getByLabel(label, { exact: true }).setInputFiles(files);
    await page.getByRole('button', { name: 'Upload', exact: true }).click();
    await page.locator('.pending').getByText(expected, { exact: true }).waitFor();
    await page.reload();
    await page.locator('.pending').getByText(expected, { exact: true }).waitFor();
  }
  await send('Choose a folder', folder, 'Summer 100%/Day 1/arrival.wav');
  assert.equal(await page.getByText('outside.wav').count(), 0);
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  await page.getByText('outside.wav', { exact: true }).waitFor();
  await send('Choose files', { name: 'solo.wav', mimeType: 'audio/wav', buffer: audio }, 'solo.wav');
  const before = requests.length;
  await page.getByRole('searchbox').fill('arrival');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByText('No files match.', { exact: false }).waitFor();
  assert.deepEqual(
    requests.slice(before).filter((r) => r.endsWith('/')),
    [],
  );
  assert.ok(
    !requests.some(
      (r) =>
        r.startsWith('GET ') &&
        (r.includes('/files/') || r.endsWith('catalog.json') || r.endsWith('suggestions.json')),
    ),
  );
  for (let i = 0; i < 2; i++) {
    const { results } = await processIncoming({ configPath, apply: true });
    const ready = results.find((r) => r.state === 'awaiting review');
    assert.ok(ready, JSON.stringify(results));
    const published = await processIncoming({ configPath, apply: true, activate: true, review: ready.review });
    assert.ok(
      published.results.some((r) => r.path === ready.path && r.state === 'published'),
      JSON.stringify(published),
    );
  }
  await page.getByText('No files match.', { exact: false }).waitFor();
  await page.goto(entry + '#/?q=arrival');
  await page.locator('.card a[href="#/file?path=' + encodeURIComponent('/Trips/Summer 100%/Day 1/arrival.wav') + '"]').waitFor();
  await page.goto(entry + '#/?q=solo');
  await page.locator('.card a[href="#/file?path=%2Fsolo.wav"]').waitFor();
  await page.route('**/current.json', (r) => r.fulfill({ json: { version: 1 } }));
  await page.reload();
  await page.getByLabel('Search unavailable').waitFor();
  assert.equal(await page.locator('.card').count(), 0);
  await page.unroute('**/current.json');
  await page.getByRole('button', { name: 'Check for new files' }).click();
  await page.locator('.card a[href="#/file?path=%2Fsolo.wav"]').waitFor();
  await page.evaluate(() => window.testWorker.dispatchEvent(new ErrorEvent('error')));
  await page.getByLabel('Search unavailable').waitFor();
  assert.equal(await page.locator('.card').count(), 0);
  await page.route(origin + '/', (route) => route.fulfill({ status: 403 }));
  await page.route(origin + '/incoming/', (route) =>
    route.fulfill({ status: 200, body: '<title>Sign in</title>' }),
  );
  await page.getByRole('link', { name: 'Browse collection', exact: true }).click();
  await page.getByText('Directory listing unavailable or incomplete.').waitFor();
  await page.getByText('Pending uploads unavailable or incomplete.').waitFor();
  await page.getByRole('button', { name: 'Check for new files' }).click();
  await page.locator('.card').getByText('Existing recording', { exact: true }).waitFor();
  await page.route(origin + '/incoming/', (route) =>
    route.fulfill({ status: 200, body: '<title>Index of /incoming/</title><a href="loose.wav">entry</a>' }),
  );
  await page.reload();
  await page.getByText(/Unmanaged.*loose.wav/).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'Browser directory and root uploads, pending state, processing, activation and SQLite recovery passed.',
  );
} finally {
  await browser?.close();
  server.close();
  await rm(root, { force: true, recursive: true });
}
