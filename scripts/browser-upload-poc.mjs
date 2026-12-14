// Opt-in live test: npm run build, then node scripts/browser-upload-poc.mjs --live
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { readCredentials } from '../src/node-tools.mjs';
import { storageFetch } from '../src/webdav.mjs';

if (process.argv[2] !== '--live') throw new Error('Pass --live to test the .env subaccount');
const credentials = await readCredentials();
if (!/^u\d+-sub\d+$/.test(credentials.username)) throw new Error('Expected a Storage Box subaccount');
const origin = `https://${credentials.username}.your-storagebox.de`;
const request = await storageFetch({ url: origin }, '.');
const path = `/vitrina-upload-${randomUUID()}.wav`;
const bytes = await readFile('examples/demo/welcome.wav');
const demo = '/vitrina-upload-demo/';
const config = JSON.parse(await readFile('examples/demo/config.json', 'utf8'));
config.site = { name: config.site.name, basePath: demo };
config.libraryUrl = demo;

async function run() {
  const browser = await chromium.launch();
  let attempted = false;
  let uploaded = false;
  try {
    const page = await browser.newPage({ httpCredentials: { ...credentials, origin } });
    // Serve only the demo locally, under the same origin as the real WebDAV file.
    // Browser authentication is scoped to that origin and never passed to page JS.
    await page.route(origin + demo + '**', route => {
      const name = new URL(route.request().url()).pathname.slice(demo.length) || 'index.html';
      if (name === 'config.json') return route.fulfill({ json: config });
      if (!/^[\w.-]+\.(html|js|css|json|png|wav)$/.test(name)) return route.abort();
      return route.fulfill({ path: `dist/${name}` });
    });
    await page.goto(origin + demo);
    await page.locator('main .page-heading').waitFor({ timeout: 5000 });
    await page.evaluate(target => {
      const input = document.createElement('input');
      input.type = 'file';
      const button = document.createElement('button');
      button.textContent = 'Test upload';
      const output = document.createElement('output');
      output.id = 'upload-result';
      document.querySelector('main').prepend(input, button, output);
      button.onclick = async () => {
        button.disabled = true;
        try {
          const options = { redirect: 'error', cache: 'no-store' };
          const before = await fetch(target, { ...options, method: 'HEAD' });
          if (before.status !== 404) {
            output.value = `HEAD ${before.status}`;
            return;
          }
          const response = await fetch(target, {
            ...options, method: 'PUT', headers: { 'If-None-Match': '*' }, body: input.files[0],
          });
          output.value = `PUT ${response.status}`;
        } catch {
          output.value = 'Browser request failed';
        }
      };
    }, path);
    await page.locator('input[type=file]').setInputFiles({ name: 'welcome.wav', mimeType: 'audio/wav', buffer: bytes });
    attempted = true;
    await page.getByRole('button', { name: 'Test upload' }).click();
    const result = await page.locator('#upload-result:not(:empty)').textContent();
    console.log(result);
    uploaded = result === 'PUT 201';
    if (!uploaded) throw new Error('Upload failed');
  } finally {
    try {
      if (attempted) {
        // Independent, authenticated readback also covers a lost PUT response.
        const get = await request(origin + path);
        console.log(`GET ${get.status}`);
        if (get.status === 200 && bytes.equals(Buffer.from(await get.arrayBuffer()))) {
          console.log(`${bytes.length} bytes verified`);
          const del = await request(origin + path, { method: 'DELETE' });
          const after = await request(origin + path, { method: 'HEAD' });
          console.log(`DELETE ${del.status}, HEAD ${after.status}`);
          if (del.status !== 204 || after.status !== 404) throw new Error('Cleanup failed');
        } else if (uploaded || get.status !== 404) throw new Error('Readback failed');
      }
    } finally {
      await browser.close();
    }
  }
}

// Browser exceptions can contain the account hostname.
await run().catch(error => {
  console.error(`Live check failed (${error.name}); check test path ${path}`);
  process.exitCode = 1;
});
