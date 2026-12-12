// Real local stack, Chrome, mediator and CLI. Serve only GitHub's immutable
// object reads from this checkout so a local revision does not need publishing.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright';

const git = (...args) => execFileSync('git', args);
const revision = process.argv[2] || git('rev-parse', 'HEAD').toString().trim();
assert.match(revision, /^[a-f0-9]{40}$/);
const headTree = git('rev-parse', `${revision}^{tree}`).toString().trim();
const tree = git('ls-tree', '-r', '-t', '-l', '-z', revision).toString().split('\0').filter(Boolean).map(row => {
  const [header, path] = row.split('\t');
  const [mode, type, sha, size] = header.split(/\s+/);
  return { path, sha, type, mode, ...(type === 'blob' ? { size: Number(size) } : {}) };
});
const blobs = new Set(tree.filter(({ type }) => type === 'blob').map(({ sha }) => sha));
const host = 'https://local.immediately.run';
const mediator = 'https://sandbox.local.immediately.run';
const github = 'https://api.github.com/repos/neumark/vitrina';
const temp = await mkdtemp(join(tmpdir(), 'vitrina-local-smoke-'));
const instance = join(temp, 'instance');
let browser, cli;
try {
  const shim = join(temp, 'bin');
  await mkdir(shim);
  await writeFile(join(shim, process.platform === 'darwin' ? 'open' : 'xdg-open'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
  cli = spawn(process.execPath, [
    'bin/vitrina.mjs', 'install', '--origin', host, '--directory', instance, '--bundle-ref', revision,
  ], { env: { ...process.env, PATH: shim + ':' + process.env.PATH }, stdio: ['ignore', 'pipe', 'pipe'] });
  const link = await new Promise((resolve, reject) => {
    let stdout = '';
    const timer = setTimeout(() => reject(new Error('CLI did not print a local launch URL')), 10_000);
    cli.once('error', reject);
    cli.once('exit', () => { clearTimeout(timer); reject(new Error('CLI exited before opening the wizard')); });
    cli.stdout.on('data', chunk => {
      stdout += chunk;
      const match = stdout.match(/https:\/\/local\.immediately\.run\/[^\s]+\n/);
      if (match) { clearTimeout(timer); resolve(match[0].trim()); }
    });
  });
  const url = new URL(link);
  const launch = JSON.parse(new URLSearchParams(url.hash.slice(1)).get('ir-companion'));
  browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext();
  await context.route(`${github}/**`, route => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/repos/neumark/vitrina/', '');
    const headers = {
      'access-control-allow-origin': host,
      'access-control-allow-methods': 'GET, OPTIONS',
      'access-control-allow-headers': 'accept, authorization, x-github-api-version',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (req.method() !== 'GET') return route.abort();
    if (path === `commits/${revision}`) return route.fulfill({ headers, json: { sha: revision, commit: { tree: { sha: headTree } } } });
    if (path === `git/trees/${headTree}`) return route.fulfill({ headers, json: { sha: headTree, tree, truncated: false } });
    const oid = path.startsWith('git/blobs/') && path.slice('git/blobs/'.length);
    if (blobs.has(oid)) {
      const bytes = git('cat-file', 'blob', oid);
      return route.fulfill({ headers, json: { sha: oid, size: bytes.length, encoding: 'base64', content: bytes.toString('base64') } });
    }
    return route.fulfill({ status: 404, headers, json: { message: 'No such Git fixture object' } });
  });
  const cdp = await browser.newBrowserCDPSession();
  const { browserContextIds: [browserContextId] } = await cdp.send('Target.getBrowserContexts');
  for (const name of ['local-network-access', 'loopback-network']) {
    await cdp.send('Browser.setPermission', {
      permission: { name }, setting: 'granted', browserContextId, origin: host, embeddedOrigin: mediator,
    });
  }
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.text().startsWith('Local companion source rejected:')) errors.push(message.text());
  });
  let posts = 0;
  page.on('request', request => {
    if (new URL(request.url()).origin === launch.origin && request.method() === 'POST') posts++;
  });
  try {
    await page.goto(link, { waitUntil: 'domcontentloaded' });
    const inspect = page.getByRole('button', { name: 'Inspect local companion' });
    await inspect.waitFor({ timeout: 45_000 });
    assert.equal(new URL(page.url()).hash, '');
    assert.equal(posts, 0);
    await inspect.click();
    const allow = page.getByRole('button', { name: 'Allow these methods' });
    await allow.waitFor({ timeout: 15_000 });
    assert.equal(posts, 1, 'Only describe may be sent before Allow');
    await allow.click();
    const wizard = page.frameLocator('iframe[title="Verified local companion stage"]').frameLocator('iframe[title="Local companion app"]');
    await wizard.getByRole('heading', { name: 'Install Vitrina' }).waitFor({ timeout: 20_000 });
    await wizard.getByText(instance, { exact: true }).waitFor();
    assert.equal(await wizard.locator('body').evaluate(() => self.origin), 'null');
    await wizard.getByLabel('Site name').fill('Synthetic local companion');
    await wizard.getByLabel('Viewer GitHub release tag').fill('v0.2.0');
    await wizard.getByLabel('Viewer archive SHA-256').fill('a'.repeat(64));
    await wizard.getByRole('button', { name: 'Review local setup' }).click();
    await wizard.getByRole('heading', { name: 'Review install' }).waitFor();
    await wizard.getByText('viewer-release.json', { exact: true }).waitFor();
    await assert.rejects(stat(instance), { code: 'ENOENT' });
    await page.getByRole('button', { name: 'Disconnect' }).click();
    await wizard.getByRole('heading', { name: 'Install Vitrina' }).waitFor({ state: 'detached' });
    console.log(`Chrome ${browser.version()}: local host compiled and ran the pinned Vitrina wizard, attached the real CLI and read the install plan.`);
  } catch (error) {
    const reason = await page.getByRole('alert').first().textContent({ timeout: 1000 }).catch(() => undefined);
    const detail = [reason, ...errors, error.message].filter(Boolean).join('\n').replaceAll(launch.secret, '[launch secret]');
    throw new Error(detail);
  }
} finally {
  await browser?.close();
  cli?.kill();
  await rm(temp, { recursive: true, force: true });
}
