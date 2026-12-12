// Browser integration of the real wizard and Node API, with a fixture host ([VIT-45](../tickets/VIT-45.md)).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { startAdminServer } from '../src/admin-server.mjs';

const root = await mkdtemp(join(tmpdir(), 'vitrina-wizard-test-'));
const instance = join(root, 'instance');
const adopted = process.argv[2] === '--adopt-only' ? process.argv[3] : undefined;
const require = createRequire(import.meta.url);
let browser, node, host;
try {
  if (adopted) node = await startAdminServer({ directory: adopted, mode: 'admin', readOnly: true });
  else {
    const [pkg] = JSON.parse(execFileSync('npm', ['pack', '--json', '--pack-destination', root], { encoding: 'utf8' }));
    node = await startAdminServer({ directory: instance, mode: 'install', packageArchive: join(root, pkg.filename) });
  }
  const { outputFiles } = await build({
    stdin: { contents: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { Wizard } from './admin/src/Wizard';
      createRoot(document.getElementById('root')).render(<Wizard request={async envelope => {
        const response = await fetch('/host-rpc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(envelope) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        return data;
      }} />);
    `, loader: 'tsx', resolveDir: process.cwd() },
    bundle: true, minify: true, write: false, alias: { react: dirname(require.resolve('react/package.json')) },
  });
  host = createServer(async (req, res) => {
    if (req.url === '/app.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(outputFiles[0].contents);
    if (req.url === '/') return res.writeHead(200, { 'Content-Type': 'text/html' })
      .end('<!doctype html><meta charset="utf-8"><div id="root"></div><script src="/app.js"></script>');
    if (req.url !== '/host-rpc' || req.method !== 'POST') return res.writeHead(404).end();
    const body = [];
    for await (const chunk of req) body.push(chunk);
    const response = await fetch(node.endpoint + '/vitrina/v1/admin', {
      method: 'POST',
      headers: {
        Origin: 'https://immediately-run-devbridge.web.app',
        Authorization: `Bearer ${node.token}`, 'Content-Type': 'application/json',
      },
      body: Buffer.concat(body),
    });
    res.writeHead(response.status, { 'Content-Type': 'application/json' }).end(await response.text());
  });
  await new Promise(resolve => host.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${host.address().port}`;
  const refused = await fetch(node.endpoint + '/vitrina/v1/admin', {
    method: 'POST', headers: { Origin: 'https://unrelated.example', Authorization: `Bearer ${node.token}` },
  });
  assert.equal(refused.status, 403);
  browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(url);
  if (adopted) {
    await page.getByRole('button', { name: 'Index freshness' }).waitFor();
    assert.equal(await page.getByRole('heading', { level: 2 }).count(), 1);
    await page.getByRole('button', { name: 'Prepare viewer and catalog' }).click();
    await page.getByRole('alert').getByText('read-only inspection', { exact: false }).waitFor();
    console.log('Fixture host: displayed the selected real instance in read-only mode; no Storage Box request was made.');
  } else {
    const installTitle = page.getByRole('heading', { name: 'Install Vitrina' }), alert = page.getByRole('alert');
    await installTitle.or(alert).waitFor();
    assert.equal(await alert.count(), 0, await alert.allTextContents());
    await page.getByLabel('Site name').fill('Synthetic wizard library');
    await page.getByLabel('Viewer GitHub release tag').fill('v9.8.7');
    await page.getByLabel('Viewer archive SHA-256').fill('a'.repeat(64));
    await page.getByRole('button', { name: 'Review local setup' }).click();
    await page.getByRole('heading', { name: 'Review install' }).waitFor();
    await assert.rejects(stat(instance), { code: 'ENOENT' });
    await page.getByRole('button', { name: 'Confirm install' }).click();
    await page.getByRole('heading', { name: 'Synthetic wizard library' }).waitFor();
    assert.ok(await stat(join(instance, 'package-lock.json')));
    assert.doesNotMatch(await page.locator('body').innerText(), new RegExp(node.token));
    await node.close();
    node = await startAdminServer({ directory: instance, mode: 'admin' });
    await page.reload();
    await page.getByRole('heading', { name: 'Synthetic wizard library' }).waitFor();
    await page.getByText('Enter Storage Box read credentials locally', { exact: false }).waitFor();
    console.log('Synthetic host: confirmed wizard install, ignored credentials and read-only admin reopening.');
  }
} finally {
  await browser?.close();
  if (host) await new Promise(resolve => host.close(resolve));
  await node?.close();
  await rm(root, { force: true, recursive: true });
}
