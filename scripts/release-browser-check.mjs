// Synthetic two-host release/rollback smoke test ([VIT-28](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-28.md)).
import { chromium } from 'playwright';
import { createServer } from 'node:https';
import { cp, mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join, resolve, extname, sep } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { buildIndex } from '../src/indexer.mjs';
import { deploy, rollback } from '../src/deploy.mjs';
import { prepareViewer } from '../src/viewer-release.mjs';

const root = await mkdtemp(join(tmpdir(), 'vitrina-release-browser-'));
const storage = join(root, 'storage'), dist = join(root, 'dist'), library = join(root, 'library');
let server, browser;
try {
  await mkdir(storage); await mkdir(library);
  const config = {
    version: 1, site: { name: 'Synthetic family', basePath: '/vitrina/' }, libraryUrl: '/',
    directorySources: [{ id: 'legacy', type: 'json', url: '../files.json' }], inventory: 'legacy',
    fullText: { transcripts: true },
    operator: { storage: { type: 'local', root: 'storage' } },
  };
  const configPath = join(root, 'config.json'), indexPath = join(library, 'index.md');
  await writeFile(configPath, JSON.stringify(config));
  const archive = join(root, 'vitrina-viewer.zip');
  const pin = execFileSync(process.execPath, ['scripts/package-viewer.mjs', archive], { encoding: 'utf8' });
  await writeFile(join(root, 'viewer-release.json'), pin);
  await prepareViewer({ configPath, out: dist, fetcher: async () => new Response(await readFile(archive)) });
  await cp('examples/demo/welcome.wav', join(storage, 'welcome.wav'));
  await writeFile(indexPath, '---\nokf_version: "0.3"\ntitle: Synthetic family\n---\n\n- [Welcome](welcome.wav.md)\n');
  await writeFile(join(library, 'welcome.wav.md'), '---\ntype: audio\nresource: welcome.wav\n---\n\n## Transcript\n\n00:01 Archive smoke fixture.\n');
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', 'library'], { cwd: root });
  execFileSync('git',['-c','user.name=Tests','-c','user.email=test@example.invalid','commit','-am','notes','-q'],{cwd:root});
  await buildIndex(configPath, join(dist, 'data'), {committedOKF:true});
  const first = await deploy(configPath, dist, { apply: true, activate: true });
  assert.equal(first.activated, true);

  const key = join(root, 'key.pem'), cert = join(root, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  server = createServer({ key: await readFile(key), cert: await readFile(cert) }, async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (pathname === '/') {
        res.setHeader('content-type', 'text/html');
        return res.end('<title>Index of /</title><h1>Index of /</h1><a href="story.pdf">story.pdf</a><a href="story-alternate.epub">story-alternate.epub</a>');
      }
      const path = resolve(storage, '.' + pathname);
      if (!path.startsWith(storage + sep)) { res.writeHead(403).end(); return; }
      res.setHeader('content-type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.wasm': 'application/wasm', '.wav': 'audio/wav' })[extname(path)] || 'application/octet-stream');
      res.end(await readFile(path));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((ok, no) => { server.once('error', no); server.listen(0, ok); });
  const port = server.address().port;
  const aliases = [`https://127.0.0.1:${port}`, `https://localhost:${port}`];
  browser = await chromium.launch();
  const errors = [];
  async function expectFiles(url, count, mediaHost) {
    const page = await browser.newPage({ ignoreHTTPSErrors: true });
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url);
    await page.locator('.card').first().waitFor();
    const icon = await page.request.get(new URL('favicon-32.png', page.url()).href);
    assert.equal(icon.status(), 200);
    assert.equal((await icon.body()).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(await page.locator('.card').count(), count);
    await page.locator('.card a[href$="%2Fwelcome.wav"]').click();
    await page.locator('audio').waitFor();
    assert.ok((await page.locator('audio').getAttribute('src')).startsWith(mediaHost + '/'));
    await page.close();
  }
  await expectFiles(aliases[0] + '/vitrina/index.html', 1, aliases[0]);
  const search = await browser.newPage({ ignoreHTTPSErrors: true });
  const wasm = search.waitForResponse(response => response.url().endsWith('/sqlite3.wasm'));
  await search.goto(aliases[0] + '/vitrina/index.html');
  await search.getByRole('searchbox').fill('archive smoke fixture');
  await search.getByRole('button', { name: 'Search', exact: true }).click();
  assert.equal(new URL((await wasm).url()).origin, aliases[0]);
  await search.getByText('Archive smoke fixture.', { exact: false }).first().waitFor();
  await search.close();

  await writeFile(join(storage, 'second.wav'), 'synthetic second audio');
  await writeFile(indexPath, (await readFile(indexPath, 'utf8')) + '- [Second](second.wav)\n');
  execFileSync('git',['-c','user.name=Tests','-c','user.email=test@example.invalid','commit','-am','notes','-q'],{cwd:root});
  await buildIndex(configPath, join(dist, 'data'), {committedOKF:true});
  const second = await deploy(configPath, dist, { apply: true, activate: true });
  assert.equal(second.previousAppId, first.appId);
  assert.notEqual(second.appId, first.appId);
  for (const alias of aliases) await expectFiles(alias + '/vitrina/index.html', 2, alias);
  await expectFiles(aliases[0] + `/vitrina/releases/${first.appId}/index.html`, 1, aliases[0]);

  const linkPage = await browser.newPage({ ignoreHTTPSErrors: true });
  await linkPage.addInitScript(() => {
    navigator.clipboard.writeText = async value => { window.copiedLink = value; };
  });
  const route = '#/file?path=%2Fwelcome.wav';
  await linkPage.goto(aliases[1] + `/vitrina/releases/${first.appId}/index.html` + route);
  await linkPage.locator('#copy-link').click();
  await linkPage.getByText('Link copied', { exact: true }).waitFor();
  const shared = await linkPage.evaluate(() => window.copiedLink);
  assert.equal(shared, aliases[1] + '/vitrina/index.html' + route);
  const switchRelease = linkPage.getByRole('link', { name: 'Open the current version' });
  await switchRelease.waitFor();
  await linkPage.getByRole('button', { name: 'Stay here' }).click();
  assert.equal(await switchRelease.count(), 0);
  assert.ok(linkPage.url().includes(first.appId));
  await linkPage.goto(aliases[1] + `/vitrina/releases/${first.appId}/index.html?from=bookmark`);
  await switchRelease.waitFor();
  await linkPage.locator('.card a[href$="%2Fwelcome.wav"]').click();
  await linkPage.locator('audio').waitFor();
  await switchRelease.click();
  await linkPage.locator('audio').waitFor();
  assert.equal(linkPage.url(), aliases[1] + `/vitrina/releases/${second.appId}/index.html?from=bookmark` + route);
  await linkPage.goto(shared);
  await linkPage.locator('audio').waitFor();
  assert.equal(linkPage.url(), aliases[1] + `/vitrina/releases/${second.appId}/index.html` + route);
  assert.equal(await switchRelease.count(), 0);

  const returned = await rollback(configPath, first.appId, { apply: true });
  assert.equal(returned.activated, true);
  await linkPage.locator('#refresh').click();
  await switchRelease.waitFor();
  assert.equal(await switchRelease.getAttribute('href'), aliases[1] + `/vitrina/releases/${first.appId}/index.html` + route);
  const entryURL = aliases[1] + '/vitrina/index.html';
  await linkPage.route(entryURL, request => request.fulfill({
    contentType: 'text/html', body: '<script>window.injected=true</script><noscript><a href="https://example.invalid/">Open</a></noscript>',
  }));
  await linkPage.reload();
  await linkPage.locator('audio').waitFor();
  assert.equal(await switchRelease.count(), 0);
  assert.equal(await linkPage.evaluate(() => window.injected), undefined);
  await linkPage.unroute(entryURL);
  await linkPage.evaluate(() => window.dispatchEvent(new Event('focus')));
  await switchRelease.waitFor();
  await linkPage.close();
  for (const alias of aliases) await expectFiles(alias + '/vitrina/index.html', 1, alias);
  await expectFiles(aliases[1] + `/vitrina/releases/${second.appId}/index.html`, 2, aliases[1]);

  config.directorySources = [{ id: 'legacy', type: 'apache', url: '/' }];
  await writeFile(configPath, JSON.stringify(config));
  const groupedDist = join(root, 'grouped');
  await prepareViewer({ configPath, out: groupedDist, fetcher: async () => new Response(await readFile(archive)) });
  await writeFile(join(storage, 'story.pdf'), 'synthetic PDF');
  await writeFile(join(storage, 'story-alternate.epub'), 'synthetic EPUB');
  await writeFile(join(library, 'story.md'), `---
type: book
title: One Story
resource: story.pdf
x-vitrina:
  id: one-story
  editions:
    - resource: story-alternate.epub
      label: E-book
    - resource: missing.epub
---

A story in two formats.`);
  await writeFile(indexPath, (await readFile(indexPath, 'utf8')) + '- [Story](story.md)\n');
  execFileSync('git', ['add', 'library'], { cwd: root });
  execFileSync('git', ['-c', 'user.name=Vitrina test', '-c', 'user.email=test@example.invalid',
    'commit', '-qm', 'Grouped catalog'], { cwd: root });
  // The earlier synthetic release published a valid baseline; its root has since
  // changed only locally and the indexed edition group can safely be published.
  const group = await buildIndex(configPath, join(groupedDist, 'data'), { committedOKF: true });
  assert.deepEqual(group.missingEditions, [{ id: 'one-story', path: '/missing.epub' }]);
  await deploy(configPath, groupedDist, { apply: true, activate: true });
  const objects = await browser.newPage({ ignoreHTTPSErrors: true });
  let listRequests = 0, legacyRequests = 0;
  objects.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/') listRequests++;
    if (url.pathname.endsWith('/catalog.json')) legacyRequests++;
  });
  const start = Date.now();
  await objects.goto(aliases[0] + '/vitrina/index.html');
  await objects.locator('.card').getByRole('link', { name: 'One Story' }).waitFor();
  assert.equal(await objects.locator('.card').getByRole('link', { name: 'One Story' }).count(), 1);
  console.log(`Indexed viewer cold startup to first group: ${Date.now() - start}ms`);
  await objects.getByRole('searchbox').fill('alternate');
  await objects.getByRole('button', { name: 'Search', exact: true }).click();
  await objects.getByText('1 entry', { exact: true }).waitFor();
  await objects.locator('.card').getByRole('link', { name: 'One Story' }).click();
  await objects.getByRole('link', { name: 'E-book' }).click();
  await objects.locator('a[aria-current="true"]').filter({ hasText: 'E-book' }).waitFor();
  assert.match(await objects.getByRole('link', { name: 'Open file' }).getAttribute('href'), /story-alternate\.epub$/);
  const sequence = objects.getByRole('navigation', { name: 'Items in this collection' });
  const back = sequence.getByRole('link', { name: 'Back' });
  const forward = sequence.getByRole('link', { name: 'Forward' });
  await sequence.getByText('2 of 3').waitFor();
  await objects.setViewportSize({ width: 360, height: 740 });
  await forward.click();
  await sequence.getByText('3 of 3').waitFor();
  assert.equal(await forward.count(), 0);
  assert.match(objects.url(), /%2Fwelcome.wav$/);
  await back.click();
  await objects.getByRole('heading', { name: 'One Story' }).waitFor();
  assert.match(objects.url(), /#\/object\?id=one-story$/);
  await back.click();
  await sequence.getByText('1 of 3').waitFor();
  assert.equal(await back.count(), 0);
  assert.match(objects.url(), /%2Fsecond.wav$/);
  await forward.click();
  await sequence.getByText('2 of 3').waitFor();
  await objects.goto(aliases[0] + '/vitrina/index.html#/file?path=%2Fstory-alternate.epub');
  await objects.getByRole('heading', { name: 'One Story' }).waitFor();
  await objects.goto(aliases[0] + '/vitrina/index.html#/?q=unmatched');
  await objects.getByText('No files match.', { exact: false }).waitFor();
  assert.equal(listRequests, 1);
  assert.equal(legacyRequests, 0);
  await objects.route('**/fulltext.sqlite', route => route.fulfill({ status: 200, body: 'invalid database' }));
  await objects.goto(aliases[0] + '/vitrina/index.html');
  await objects.getByText('SQLite catalog unavailable. Directory mode', { exact: false }).waitFor();
  await objects.getByRole('link', { name: 'story-alternate.epub', exact: true }).waitFor();
  await objects.getByRole('link', { name: 'story.pdf', exact: true }).waitFor();
  assert.equal(listRequests, 2);
  await objects.close();
  assert.deepEqual(errors, []);
  console.log('Two-host old/new release and manual rollback browser checks passed.');
} finally {
  await browser?.close();
  if (server) await new Promise(ok => server.close(ok));
  await rm(root, { recursive: true, force: true });
}
