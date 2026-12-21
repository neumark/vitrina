// Browser integration of the real wizard and Node API, with a fixture host ([VIT-45](../tickets/VIT-45.md)).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { startAdminServer } from '../src/admin-server.mjs';
import { connectFixture, launchSecret } from './admin-companion-fixture.mjs';
import { COMPANION_ROUTE } from '@immediately-run/cli/companion';

const root = await mkdtemp(join(tmpdir(), 'vitrina-wizard-test-'));
const instance = join(root, 'instance');
const adopted = process.argv[2] === '--adopt-only' ? process.argv[3] : undefined;
const realFetch = globalThis.fetch;
let browser, node, host;
const revision = 'a'.repeat(40);
try {
  let pin;
  if (adopted) node = await startAdminServer({ directory: adopted, mode: 'admin', revision, readOnly: true });
  else {
    const [pkg] = JSON.parse(execFileSync('npm', ['pack', '--json', '--pack-destination', root], { encoding: 'utf8' }));
    const archive = join(root, 'vitrina-viewer.zip');
    pin = JSON.parse(execFileSync(process.execPath, ['scripts/package-viewer.mjs', archive], { encoding: 'utf8' }));
    const archiveURL = `https://github.com/neumark/vitrina/releases/download/${pin.tag}/vitrina-viewer.zip`;
    globalThis.fetch = async (input, ...args) =>
      String(input) === archiveURL ? new Response(await readFile(archive)) : realFetch(input, ...args);
    node = await startAdminServer({
      directory: instance, mode: 'install', revision, packageArchive: join(root, pkg.filename),
    });
  }
  let companion = await connectFixture(node);
  const { outputFiles } = await build({
    stdin: { contents: `
      globalThis.__immediatelyRun__ = { transport: {
        sendMessage() {},
        onMessage() { return { dispose() {} }; },
        async protocolRequest(protocol, method, [params]) {
          const response = await fetch('/host-rpc', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ protocol, method, params }),
          });
          return response.json();
        },
      }};
      void import('./admin/src/entry.ts');
    `, loader: 'ts', resolveDir: process.cwd() },
    bundle: true, minify: true, write: false,
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  host = createServer(async (req, res) => {
    if (req.url === '/app.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(outputFiles[0].contents);
    if (req.url === '/') return res.writeHead(200, { 'Content-Type': 'text/html' })
      .end('<!doctype html><meta charset="utf-8"><div id="root"></div><script src="/app.js"></script>');
    if (req.url !== '/host-rpc' || req.method !== 'POST') return res.writeHead(404).end();
    const body = [];
    for await (const chunk of req) body.push(chunk);
    const rpc = JSON.parse(Buffer.concat(body));
    if (rpc.protocol !== 'companion') return res.writeHead(400).end();
    const response = rpc.method === 'catalog' ? { ok: true, data: companion.catalog }
      : await companion.invoke(rpc.params.method, rpc.params.params);
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(response));
  });
  await new Promise(resolve => host.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${host.address().port}`;
  const refused = await fetch(node.origin + COMPANION_ROUTE, {
    method: 'POST', headers: { Origin: 'https://unrelated.example', 'Content-Type': 'application/jose' }, body: 'x',
  });
  assert.equal(refused.status, 403);
  browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(url);
  if (adopted) {
    await page.getByText('Project and publishing').click();
    await page.getByRole('button', { name: 'Index freshness' }).waitFor();
    assert.equal(await page.getByRole('heading', { level: 2 }).count(), 1);
    await page.getByRole('button', { name: 'Prepare viewer and catalog' }).click();
    await page.getByRole('alert').getByText('method is unavailable', { exact: false }).waitFor();
    console.log('Fixture host: displayed the selected real instance in read-only mode; no Storage Box request was made.');
  } else {
    const installTitle = page.getByRole('heading', { name: 'Install Vitrina' }), alert = page.getByRole('alert');
    await installTitle.or(alert).waitFor();
    assert.equal(await alert.count(), 0, await alert.allTextContents());
    await page.getByLabel('Site name').fill('Synthetic wizard library');
    await page.getByLabel('Viewer GitHub release tag').fill(pin.tag);
    await page.getByLabel('Viewer archive SHA-256').fill(pin.sha256);
    await page.getByRole('button', { name: 'Review local setup' }).click();
    await page.getByRole('heading', { name: 'Review install' }).waitFor();
    await assert.rejects(stat(instance), { code: 'ENOENT' });
    await page.getByRole('button', { name: 'Create project' }).click();
    await page.getByRole('heading', { name: 'Synthetic wizard library' }).waitFor();
    assert.ok(await stat(join(instance, 'package-lock.json')));
    assert.doesNotMatch(await page.locator('body').innerText(), new RegExp(launchSecret(node.launchUrl)));

    const storage = join(root, 'storage');
    await mkdir(storage);
    for (const name of ['albums', 'letters']) {
      await mkdir(join(storage, name));
      await writeFile(join(storage, name, 'sample.pdf'), 'test');
    }
    await mkdir(join(instance, '.vitrina'), { recursive: true });
    const selectStorage = path => writeFile(join(instance, '.vitrina', 'operator.json'),
      JSON.stringify({ storage: { type: 'local', root: path } }));
    await selectStorage(storage);
    const git = (...args) => execFileSync('git', args, { cwd: instance, encoding: 'utf8' });
    git('add', 'library');
    git('-c', 'user.name=Vitrina test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Library');
    const commit = git('rev-parse', 'HEAD').trim();
    await page.getByText('Project and publishing', { exact: true }).click();
    await page.getByRole('button', { name: 'Prepare viewer and catalog' }).click();
    await page.getByText(`"okfCommit": "${commit}"`, { exact: false }).waitFor();
    await page.getByText('"inventoryScannedAt":', { exact: false }).waitFor();
    const selection = page.getByLabel('Opening collection');
    await selection.selectOption('/letters/');
    await page.locator('.caption strong').getByText('letters').waitFor();
    const config = async () => JSON.parse(await readFile(join(instance, 'config.json'), 'utf8'));
    assert.equal((await config()).site.caseCollection, undefined);
    await page.getByRole('button', { name: 'Save selection' }).click();
    await page.getByText('Saved locally.', { exact: false }).waitFor();
    assert.equal((await config()).site.caseCollection, '/letters/');
    await page.reload();
    await selection.waitFor();
    assert.equal(await selection.inputValue(), '/letters/');
    await page.getByText('Project and publishing', { exact: true }).click();
    await page.getByRole('button', { name: 'Prepare viewer and catalog' }).click();
    await page.getByText('"inventoryScannedAt":', { exact: false }).waitFor();
    const entry = join(storage, 'vitrina/index.html');
    const requestActivation = async () => {
      await page.getByRole('button', { name: 'Review activation' }).click();
      await page.getByRole('heading', { name: 'Review deploy' }).or(alert).waitFor();
      assert.equal(await alert.count(), 0, (await alert.allTextContents()).join(' '));
      const destination = await page.locator('[data-destination]').innerText();
      assert.match(destination, /Live entry: \/vitrina\/index.html/);
      return destination.match(/Release: ([a-f0-9]{24})/)[1];
    };
    await requestActivation();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await assert.rejects(stat(entry), { code: 'ENOENT' });
    await requestActivation();
    const otherStorage = join(root, 'other-storage');
    await mkdir(otherStorage);
    await selectStorage(otherStorage);
    await page.getByRole('button', { name: 'Activate release' }).click();
    await page.getByRole('alert').getByText('The release plan changed', { exact: false }).waitFor();
    await assert.rejects(stat(entry), { code: 'ENOENT' });
    await assert.rejects(stat(join(otherStorage, 'vitrina/index.html')), { code: 'ENOENT' });
    await selectStorage(storage);
    const finalActivation = await requestActivation();
    await page.getByRole('button', { name: 'Activate release' }).click();
    await page.getByText('"activated": true', { exact: false }).waitFor();
    await page.getByRole('status').waitFor({ state: 'hidden' });
    assert.match(await readFile(entry, 'utf8'), new RegExp(finalActivation));
    const published = JSON.parse(await readFile(join(storage, 'vitrina/releases', finalActivation, 'config.json'), 'utf8'));
    assert.equal(published.site.caseCollection, '/letters/');

    await node.close();
    node = await startAdminServer({ directory: instance, mode: 'admin', revision, readOnly: true });
    companion = await connectFixture(node);
    await page.reload();
    await page.getByRole('heading', { name: 'Synthetic wizard library' }).waitFor();
    await page.getByText('Read-only connection.', { exact: false }).waitFor();
    assert.equal(await selection.isDisabled(), true);
    await page.getByText('Project and publishing', { exact: true }).click();
    await page.getByText('Configure the subvolume SSH key in .vitrina/operator.json', { exact: false }).waitFor();
    console.log('Synthetic host: confirmed wizard install, pinned archive, committed catalog, browser-only save and activation, and read-only admin reopening.');
  }
} finally {
  globalThis.fetch = realFetch;
  await browser?.close();
  await node?.close();
  if (host) await new Promise(resolve => host.close(resolve));
  await rm(root, { force: true, recursive: true });
}
