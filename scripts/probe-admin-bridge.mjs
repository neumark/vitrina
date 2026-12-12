// Browser rehearsal with immediately.run's mediator source and a synthetic Node service.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { chromium } from 'playwright';

const source = process.argv[2];
if (!source) throw new Error('Usage: node scripts/probe-admin-bridge.mjs PATH_TO_SITE_MAIN/devbridge');
const files = Object.fromEntries(await Promise.all(
  ['index.html', 'bridge.js', 'core.js'].map(async name => [name, await readFile(join(source, name), 'utf8')]),
));
const route = '/vitrina/v1/check';
const marker = "  POST: ['/debug',";
assert(files['core.js'].includes(marker), 'Update the proof to match the current mediator route declaration');
const host = 'https://immediately.run';
const mediator = 'https://immediately-run-devbridge.web.app';
const token = randomBytes(24).toString('hex');
let accepted = 0;
const server = createServer(async (req, res) => {
  if (req.headers.origin !== mediator || req.headers.host !== new URL(endpoint).host) {
    res.writeHead(403).end();
    return;
  }
  res.setHeader('Access-Control-Allow-Origin', mediator);
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'POST');
  res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
  if (req.method === 'OPTIONS') return res.writeHead(204).end();
  if (req.headers.authorization !== `Bearer ${token}`) return res.writeHead(401).end();
  if (req.method !== 'POST' || req.url !== route) return res.writeHead(404).end();
  let bytes = '';
  for await (const chunk of req) {
    bytes += chunk;
    if (bytes.length > 1024) return res.writeHead(413).end();
  }
  if (bytes !== '{"version":1}') return res.writeHead(400).end();
  accepted++;
  res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"version":1,"fixture":true}');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const endpoint = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext();
  // Use Chromium's normal permission decision (allow) without disabling the checks.
  const cdp = await browser.newBrowserCDPSession();
  const { browserContextIds: [browserContextId] } = await cdp.send('Target.getBrowserContexts');
  const permissions = setting => Promise.all(['local-network-access', 'loopback-network'].map(name =>
    cdp.send('Browser.setPermission', {
      permission: { name }, setting, origin: host, embeddedOrigin: mediator, browserContextId,
    })));
  await permissions('granted');
  const page = await context.newPage();
  let candidate = false;
  await page.route(`${host}/**`, request => request.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><title>Synthetic immediately.run host</title>',
    headers: {
      'Content-Security-Policy': `default-src 'none'; frame-src ${mediator}; connect-src 'none'`,
    },
  }));
  await page.route(`${mediator}/**`, request => {
    const name = new URL(request.request().url()).pathname.slice(1) || 'index.html';
    const body = files[name];
    if (!body) return request.fulfill({ status: 404 });
    return request.fulfill({
      body: candidate && name === 'core.js' ? body.replace(marker, `  POST: ['${route}', '/debug',`) : body,
      contentType: name.endsWith('.html') ? 'text/html' : 'text/javascript',
      headers: {
        'Content-Security-Policy': `default-src 'none'; script-src 'self'; connect-src http://127.0.0.1:*; frame-ancestors ${host}`,
      },
    });
  });
  async function connect(requests) {
    await page.goto(`${host}/probe#ir-endpoint=${encodeURIComponent(endpoint)}&ir-token=${token}`);
    return page.evaluate(async ({ mediator, requests }) => {
      const locator = new URLSearchParams(location.hash.slice(1));
      const endpoint = locator.get('ir-endpoint');
      const token = locator.get('ir-token');
      history.replaceState(null, '', location.pathname);
      const frame = document.createElement('iframe');
      frame.sandbox = 'allow-scripts allow-same-origin';
      frame.allow = 'local-network-access; loopback-network';
      frame.src = mediator;
      const port = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('mediator did not connect')), 5000);
        const ready = event => {
          if (event.origin !== mediator || event.source !== frame.contentWindow || event.data.type !== 'ir-devbridge:ready') return;
          clearTimeout(timer);
          removeEventListener('message', ready);
          const channel = new MessageChannel();
          frame.contentWindow.postMessage({ type: 'ir-devbridge:connect' }, mediator, [channel.port2]);
          resolve(channel.port1);
        };
        addEventListener('message', ready);
        document.body.append(frame);
      });
      return Promise.all(requests.map(({ path, badToken }, index) => new Promise((resolve, reject) => {
        const id = String(index);
        const timer = setTimeout(() => reject(new Error('mediator request timed out')), 5000);
        let result;
        const receive = ({ data }) => {
          if (data.id !== id) return;
          if (data.type === 'head') result = { status: data.status, body: '' };
          if (data.type === 'chunk') result.body += new TextDecoder().decode(data.bytes);
          if (data.type === 'fail' || data.type === 'end') {
            clearTimeout(timer);
            port.removeEventListener('message', receive);
            resolve(data.type === 'fail' ? { error: data.error } : result);
          }
        };
        port.addEventListener('message', receive);
        port.start();
        port.postMessage({
          type: 'fetch', id, method: 'POST', endpoint, token: badToken ? 'wrong' : token, path,
          headers: { 'content-type': 'application/json' }, body: '{"version":1}',
        });
      })));
    }, { mediator, requests });
  }

  const [unmodified] = await connect([{ path: route }]);
  assert.match(unmodified.error, /not a dev-server route/);
  assert.equal(accepted, 0);
  candidate = true;
  const [ok, denied, unknown] = await connect([
    { path: route }, { path: route, badToken: true }, { path: '/vitrina/v1/unknown' },
  ]);
  assert.deepEqual(ok, { status: 200, body: '{"version":1,"fixture":true}' });
  assert.equal(denied.status, 401);
  assert.match(unknown.error, /not a dev-server route/);
  assert.equal(accepted, 1);
  assert.equal(new URL(page.url()).hash, '');
  await permissions('denied');
  const [blocked] = await connect([{ path: route }]);
  assert.equal(blocked.error, 'Failed to fetch');
  assert.equal(accepted, 1);
  console.log(`Chrome ${browser.version()}: original mediator rejected the new route; candidate relayed valid JSON, denied the bad token, rejected an unlisted route and honored denied browser permission.`);
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
