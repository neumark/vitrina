// Browser integration of the real wizard and Node API, with a fixture host ([VIT-45](../tickets/VIT-45.md)).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { startAdminServer } from '../src/admin-server.mjs';
import { connectFixture } from './admin-companion-fixture.mjs';

const root = await mkdtemp(join(tmpdir(), 'vitrina-wizard-test-'));
const instance = join(root, 'instance');
const adopted = process.argv[2] === '--adopt-only' ? process.argv[3] : undefined;
const require = createRequire(import.meta.url);
const realFetch = globalThis.fetch;
let browser, node, host;
const revision = 'a'.repeat(40);
try {
  let approvalRequested = Promise.withResolvers();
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
      confirmEffect: (effect, signal) => {
        const answer = Promise.withResolvers();
        signal.addEventListener('abort', () => answer.resolve(false), { once: true });
        approvalRequested.resolve({ effect, confirm: answer.resolve });
        approvalRequested = Promise.withResolvers();
        return answer.promise;
      },
    });
  }
  let companion = await connectFixture(node);
  const { outputFiles } = await build({
    stdin: { contents: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import App from './admin/src/App';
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
      createRoot(document.getElementById('root')).render(<App />);
    `, loader: 'tsx', resolveDir: process.cwd() },
    bundle: true, minify: true, write: false,
    define: { 'process.env.NODE_ENV': '"production"' },
    alias: { react: dirname(require.resolve('react/package.json')) },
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
  const refused = await companion.raw(await companion.seal('describe'), { Origin: 'https://unrelated.example' });
  assert.equal(refused.status, 403);
  browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(url);
  if (adopted) {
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
    const installApproval = approvalRequested.promise;
    await page.getByRole('button', { name: 'Request install' }).click();
    await page.getByRole('status').waitFor();
    const installation = await installApproval;
    assert.equal(installation.effect.config.site.name, 'Synthetic wizard library');
    await assert.rejects(stat(instance), { code: 'ENOENT' });
    installation.confirm(true);
    await page.getByRole('heading', { name: 'Synthetic wizard library' }).waitFor();
    assert.ok(await stat(join(instance, 'package-lock.json')));
    assert.doesNotMatch(await page.locator('body').innerText(), new RegExp(node.secret));

    const storage = join(root, 'storage');
    await mkdir(storage);
    await mkdir(join(instance, '.vitrina'), { recursive: true });
    const selectStorage = path => writeFile(join(instance, '.vitrina', 'operator.json'),
      JSON.stringify({ storage: { type: 'local', root: path } }));
    await selectStorage(storage);
    const git = (...args) => execFileSync('git', args, { cwd: instance, encoding: 'utf8' });
    git('add', 'library');
    git('-c', 'user.name=Vitrina test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Library');
    const commit = git('rev-parse', 'HEAD').trim();
    await page.getByRole('button', { name: 'Prepare viewer and catalog' }).click();
    await page.getByText(`"okfCommit": "${commit}"`, { exact: false }).waitFor();
    await page.getByText('"inventoryScannedAt":', { exact: false }).waitFor();
    const entry = join(storage, 'vitrina/index.html');
    const requestActivation = async () => {
      await page.getByRole('button', { name: 'Review activation' }).click();
      await page.getByRole('heading', { name: 'Review deploy' }).waitFor();
      const approval = approvalRequested.promise;
      await page.getByRole('button', { name: 'Request deploy' }).click();
      const pending = await approval;
      assert.equal(pending.effect.entryPoint, '/vitrina/index.html');
      assert.equal(pending.effect.target.root, storage);
      assert.match(pending.effect.digest, /^[a-f0-9]{64}$/);
      return pending;
    };
    const firstActivation = await requestActivation();
    firstActivation.confirm(false);
    await page.getByRole('alert').getByText('terminal approval was declined', { exact: false }).waitFor();
    await assert.rejects(stat(entry), { code: 'ENOENT' });
    const changed = await requestActivation();
    const otherStorage = join(root, 'other-storage');
    await mkdir(otherStorage);
    await selectStorage(otherStorage);
    changed.confirm(true);
    await page.getByRole('alert').getByText('The release plan changed', { exact: false }).waitFor();
    await assert.rejects(stat(entry), { code: 'ENOENT' });
    await assert.rejects(stat(join(otherStorage, 'vitrina/index.html')), { code: 'ENOENT' });
    await selectStorage(storage);
    const finalActivation = await requestActivation();
    finalActivation.confirm(true);
    await page.getByText('"activated": true', { exact: false }).waitFor();
    assert.match(await readFile(entry, 'utf8'), new RegExp(finalActivation.effect.appId));

    await node.close();
    node = await startAdminServer({ directory: instance, mode: 'admin', revision, readOnly: true });
    companion = await connectFixture(node);
    await page.reload();
    await page.getByRole('heading', { name: 'Synthetic wizard library' }).waitFor();
    await page.getByText('Enter Storage Box read credentials locally', { exact: false }).waitFor();
    console.log('Synthetic host: confirmed wizard install, pinned archive, committed catalog, separately approved activation, and read-only admin reopening.');
  }
} finally {
  globalThis.fetch = realFetch;
  await browser?.close();
  await node?.close();
  if (host) await new Promise(resolve => host.close(resolve));
  await rm(root, { force: true, recursive: true });
}
