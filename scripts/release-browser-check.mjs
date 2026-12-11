// Synthetic two-host release/rollback smoke test ([VIT-28](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-28.md)).
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { cp, mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join, resolve, extname, sep } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { buildIndex } from '../src/indexer.mjs';
import { deploy, rollback } from '../src/deploy.mjs';

const root = await mkdtemp(join(tmpdir(), 'vitrina-release-browser-'));
const storage = join(root, 'storage'), dist = join(root, 'dist'), library = join(root, 'library');
let server, browser;
try {
  await mkdir(storage); await mkdir(library);
  await cp('dist', dist, { recursive: true });
  const config = {
    version: 1, site: { name: 'Synthetic family', basePath: '/vitrina/' }, libraryUrl: '/',
    directorySources: [{ id: 'legacy', type: 'json', url: '../files.json' }], inventory: 'legacy',
    operator: { storage: { type: 'local', root: 'storage' } },
  };
  const configPath = join(root, 'config.json'), indexPath = join(library, 'index.md');
  await writeFile(configPath, JSON.stringify(config));
  const { operator, ...publicConfig } = config;
  await writeFile(join(dist, 'config.json'), JSON.stringify(publicConfig));
  await cp('examples/demo/welcome.wav', join(storage, 'welcome.wav'));
  await writeFile(indexPath, '---\nokf_version: "0.3"\ntitle: Synthetic family\n---\n\n- [Welcome](welcome.wav)\n');
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', 'library'], { cwd: root });
  await buildIndex(configPath, join(dist, 'data'));
  const first = await deploy(configPath, dist, { apply: true, activate: true });
  assert.equal(first.activated, true);

  server = createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      const path = resolve(storage, '.' + pathname);
      if (!path.startsWith(storage + sep)) { res.writeHead(403).end(); return; }
      res.setHeader('content-type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.wasm': 'application/wasm', '.wav': 'audio/wav' })[extname(path)] || 'application/octet-stream');
      res.end(await readFile(path));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((ok, no) => { server.once('error', no); server.listen(0, ok); });
  const port = server.address().port;
  const aliases = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
  browser = await chromium.launch();
  const errors = [];
  async function expectFiles(url, count, mediaHost) {
    const page = await browser.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url);
    await page.locator('.card').first().waitFor();
    const icon = await page.request.get(new URL('favicon-32.png', page.url()).href);
    assert.equal(icon.status(), 200);
    assert.equal((await icon.body()).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(await page.locator('.card').count(), count);
    await page.locator('.card').filter({ hasText: '/welcome.wav' }).locator('a').first().click();
    await page.locator('audio').waitFor();
    assert.ok((await page.locator('audio').getAttribute('src')).startsWith(mediaHost + '/'));
    await page.close();
  }
  await expectFiles(aliases[0] + '/vitrina/index.html', 1, aliases[0]);

  await writeFile(join(storage, 'second.wav'), 'synthetic second audio');
  await writeFile(indexPath, (await readFile(indexPath, 'utf8')) + '- [Second](second.wav)\n');
  await buildIndex(configPath, join(dist, 'data'));
  const second = await deploy(configPath, dist, { apply: true, activate: true });
  assert.equal(second.previousAppId, first.appId);
  assert.notEqual(second.appId, first.appId);
  for (const alias of aliases) await expectFiles(alias + '/vitrina/index.html', 2, alias);
  await expectFiles(aliases[0] + `/vitrina/releases/${first.appId}/index.html`, 1, aliases[0]);

  const linkPage = await browser.newPage();
  await linkPage.goto(aliases[1] + '/vitrina/index.html#/file?path=%2Fwelcome.wav');
  await linkPage.locator('audio').waitFor();
  assert.match(linkPage.url(), /#\/file\?path=%2Fwelcome.wav/);
  await linkPage.close();

  const returned = await rollback(configPath, first.appId, { apply: true });
  assert.equal(returned.activated, true);
  for (const alias of aliases) await expectFiles(alias + '/vitrina/index.html', 1, alias);
  await expectFiles(aliases[1] + `/vitrina/releases/${second.appId}/index.html`, 2, aliases[1]);
  assert.deepEqual(errors, []);
  console.log('Two-host old/new release and manual rollback browser checks passed.');
} finally {
  await browser?.close();
  if (server) await new Promise(ok => server.close(ok));
  await rm(root, { recursive: true, force: true });
}
