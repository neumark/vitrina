// Opt-in disposable same-origin capability check ([VIT-55](../tickets/VIT-55.md)).
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { readCredentials } from '../src/node-tools.mjs';
import { storageFetch } from '../src/webdav.mjs';
import { children } from '../src/incoming.mjs';
import { queueStore } from '../src/queue-store.mjs';

if (process.argv[2] !== '--live') throw new Error('Pass --live to test the .env subaccount');
const credentials = await readCredentials();
if (!/^u\d+-sub\d+$/.test(credentials.username)) throw new Error('Expected a Storage Box subaccount');
const origin = `https://${credentials.username}.your-storagebox.de`;
const request = await storageFetch({ url: origin }, '.');
const root = `/vitrina-check-${randomUUID()}/`;
const demo = '/vitrina-upload-demo/';
const bytes = await readFile('examples/demo/welcome.wav');
const config = JSON.parse(await readFile('dist/config.json'));
Object.assign(config, { uploads: true, libraryUrl: root, catalogUrl: demo + 'data/current.json' });

async function check(method, path, expected, options = {}) {
  const r = await request(origin + path, { method, signal: AbortSignal.timeout(30000), ...options });
  console.log(method, r.status);
  if (r.status !== expected) throw new Error('Unexpected status');
  return r;
}
async function run() {
  const browser = await chromium.launch();
  let owned = false;
  try {
    await check('MKCOL', root, 201);
    owned = true;
    const page = await browser.newPage({ httpCredentials: { ...credentials, origin } });
    page.setDefaultTimeout(20000);
    await page.route(origin + demo + '**', (route) => {
      const name = new URL(route.request().url()).pathname.slice(demo.length) || 'index.html';
      if (name === 'config.json') return route.fulfill({ json: config });
      if (!/^[\w/-]+\.(html|js|css|json|png|wav|sqlite|wasm)$/.test(name)) return route.abort();
      return route.fulfill({ path: `dist/${name}` });
    });
    page.on('response', (r) => {
      if (r.url().startsWith(origin + root)) console.log('Browser', r.request().method(), r.status());
    });
    await page.goto(origin + demo);
    await page.getByRole('button', { name: 'Upload', exact: true }).click();
    await page
      .getByLabel('Files', { exact: true })
      .setInputFiles({ name: 'welcome.wav', mimeType: 'audio/wav', buffer: bytes });
    await page.getByRole('button', { name: 'Submit upload' }).click();
    await page.locator('.pending').getByText('welcome.wav').waitFor();
    const queue = root + 'incoming/';
    const [batch] = children(await (await check('GET', queue, 200)).text(), origin + queue);
    if (!/^[a-f0-9-]{36}\/$/.test(batch)) throw new Error('Missing batch');
    const payload = queue + batch + 'files/welcome.wav.bin';
    const store = await queueStore({ operator: { storage: { type: 'webdav', url: origin + root } } }, '.');
    const scan = await store.discover();
    if (scan.jobs.length !== 1) throw new Error('Queue discovery failed');
    const { path } = scan.jobs[0];
    const marker = await store.manifest(path + 'ready.json');
    await store.verifyTree(path, marker.files);
    await store.snapshot(path + 'files/welcome.wav.bin', marker.files[0]);
    console.log('Operator discovery and SHA-256 verified');
    await check('PUT', payload, 412, { headers: { 'If-None-Match': '*' }, body: 'conflict' });
    await check('PUT', root + 'conflict.wav', 201, { headers: { 'If-None-Match': '*' }, body: 'conflict' });
    await check('MOVE', root + 'conflict.wav', 412, {
      headers: { Destination: origin + payload, Overwrite: 'F' },
    });
    const read = await check('GET', payload, 200);
    if (!bytes.equals(Buffer.from(await read.arrayBuffer()))) throw new Error('Unexpected bytes');
    const inert =
      /^attachment/i.test(read.headers.get('content-disposition') || '') ||
      /^application\/octet-stream(?:;|$)/i.test(read.headers.get('content-type') || '');
    console.log('Content verified. Inert binary delivery:', inert);
    if (!inert) process.exitCode = 1;
  } finally {
    await browser.close();
    if (owned) {
      await check('DELETE', root, 204);
      await check('HEAD', root, 404);
    }
  }
}
// Browser exceptions can contain the account hostname.
await run().catch((error) => {
  console.error(`Live check failed (${error.name}); disposable path ${root}`);
  process.exitCode = 1;
});
