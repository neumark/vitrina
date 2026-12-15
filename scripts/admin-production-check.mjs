// Opt-in production browser smoke check; never stages or activates an instance.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import { startAdminServer } from '../src/admin-server.mjs';
import { launchSecret } from './admin-companion-fixture.mjs';

const [revision, adopted, baseURL] = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
if (!/^[a-f0-9]{40}$/.test(revision || ''))
  throw new Error('Usage: node scripts/admin-production-check.mjs COMMIT [INSTANCE_DIR [BASE_URL]] [--github-cli] [--create|--deny-loopback|--foreign-mount]');
const authenticatedGitHub = process.argv.includes('--github-cli');
const deny = process.argv.includes('--deny-loopback');
const foreignMount = process.argv.includes('--foreign-mount');
const create = process.argv.includes('--create');
if (create && (adopted || deny || foreignMount)) throw new Error('--create requires a new synthetic instance');
const github = /^https:\/\/api\.github\.com\/repos\/neumark\/vitrina(?:[/?]|$)/;
const run = promisify(execFile);
const work = await mkdtemp(join(tmpdir(), 'vitrina-production-smoke-'));
const directory = adopted || join(work, 'synthetic-instance');
let browser, session;
try {
  let packageArchive;
  if (create) {
    const { stdout } = await run('npm', ['pack', '--json', '--pack-destination', work]);
    packageArchive = join(work, JSON.parse(stdout)[0].filename);
  }
  session = await startAdminServer({
    directory, mode: adopted ? 'admin' : 'install', revision, baseURL, readOnly: Boolean(adopted), packageArchive,
    // --create is restricted above to the disposable fixture instance.
    confirmEffect: async effect => create && effect.operation === 'install' && effect.root === directory,
  });
  browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext();
  async function serveCandidate(origin, directory, entry) {
    // Rehearse a candidate using the production origin and its actual security
    // headers. This branch is never used by a production smoke check.
    const production = await fetch(origin);
    const headers = Object.fromEntries([...production.headers].filter(([key]) =>
      key.startsWith('content-security-policy') || key.startsWith('cross-origin-') || key === 'permissions-policy'));
    const root = resolve(directory);
    await context.route(new RegExp('^' + origin.replaceAll('.', '\\.') + '/'), async route => {
      const { pathname } = new URL(route.request().url());
      const name = pathname === '/' || (entry && pathname.startsWith('/present/')) ? '/index.html' : pathname;
      const file = resolve(root, '.' + name);
      if (!file.startsWith(root + sep)) return route.fallback();
      const contents = await readFile(file).catch(() => undefined);
      if (!contents) return route.fallback();
      const type = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json' }[extname(file)];
      return route.fulfill({ status: 200, headers, contentType: type, body: contents });
    });
  }
  const hostBuild = process.env.VITRINA_CANDIDATE_HOST_BUILD;
  const mediatorSource = process.env.VITRINA_CANDIDATE_MEDIATOR;
  if (hostBuild || mediatorSource) {
    if (!hostBuild || !mediatorSource) throw new Error('Provide both the candidate host and candidate mediator');
    await serveCandidate('https://immediately.run', hostBuild, true);
    await serveCandidate('https://immediately-run-devbridge.web.app', mediatorSource, false);
  }
  if (authenticatedGitHub) {
    // Let the local GitHub CLI read public repository objects if the browser's
    // anonymous quota is exhausted. No credential is read or sent to the browser.
    await context.route(github, async route => {
      const request = route.request();
      const headers = {
        'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'accept, authorization, x-github-api-version',
      };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (request.method() !== 'GET') return route.abort();
      const { pathname, search } = new URL(request.url());
      try {
        const { stdout } = await run('gh', ['api', '-X', 'GET', pathname + search], { timeout: 15_000, maxBuffer: 8 * 1024 * 1024 });
        return route.fulfill({ status: 200, headers, contentType: 'application/json', body: stdout });
      } catch {
        return route.fulfill({ status: 404, headers, contentType: 'application/json', body: '{"message":"Repository object unavailable"}' });
      }
    });
  }
  const cdp = await browser.newBrowserCDPSession();
  const { browserContextIds: [browserContextId] } = await cdp.send('Target.getBrowserContexts');
  for (const name of ['local-network-access', 'loopback-network']) {
    await cdp.send('Browser.setPermission', {
      permission: { name }, setting: deny ? 'denied' : 'granted', browserContextId,
      origin: 'https://immediately.run', embeddedOrigin: 'https://immediately-run-devbridge.web.app',
    });
  }
  const page = await context.newPage();
  let localPosts = 0;
  page.on('request', request => {
    if (new URL(request.url()).origin === session.origin && request.method() === 'POST') {
      localPosts++;
    }
  });
  const url = new URL(session.launchUrl);
  if (foreignMount) url.pathname = url.pathname.replace(/\/bundle\/admin\/$/, '/');
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  const wizard = page.frameLocator('iframe[title="Verified local companion stage"]')
    .frameLocator('iframe[title="Local companion app"]');
  const inspect = page.getByRole('button', { name: 'Inspect local companion', exact: true });
  const allow = page.getByRole('button', { name: 'Allow these methods', exact: true });
  try {
    await page.waitForFunction(() => !window.location.hash.includes('ir-companion'), undefined, { timeout: 15_000 });
  } catch {
    throw new Error('Production has not consumed the generic companion launch field.');
  }
  assert.equal(localPosts, 0, 'No discovery request is allowed before Inspect');
  if (!foreignMount) {
    await inspect.click({ timeout: 45_000 });
    if (!deny) await allow.click({ timeout: 15_000 });
  }
  if (deny || foreignMount) {
    await page.getByRole('alert').getByText(/companion/i).waitFor({ timeout: 45_000 });
    assert.equal(localPosts, 0, 'No HTTP POST on browser denial or an ineligible stage');
    assert.equal(await allow.count(), 0);
    console.log(`${hostBuild ? 'Candidate' : 'Production'} refused ${deny ? 'denied Chrome loopback permission' : 'a different mount'}.`);
  } else {
    try {
      const retry = wizard.getByRole('button', { name: 'Retry connection' });
      if (await retry.isVisible()) await retry.click();
      await wizard.getByRole('heading', { name: adopted ? 'Vitrina administration' : 'Install Vitrina', exact: true })
        .waitFor({ timeout: 45_000 });
      await wizard.getByText('Local project:', { exact: false }).waitFor({ timeout: 10_000 });
    } catch {
      const alert = await wizard.getByRole('alert').first().textContent({ timeout: 2000 }).catch(() => undefined);
      throw new Error(alert || 'Production did not open the Vitrina stage. Check GitHub access and the deployed host revision.');
    }
    assert.equal(new URL(page.url()).hash, '');
    assert.doesNotMatch(await wizard.locator('body').innerText(), new RegExp(launchSecret(session.launchUrl)));
    if (adopted && baseURL) {
      await wizard.getByRole('button', { name: 'Check read access' }).click();
      const read = wizard.getByText('"readAccess": true', { exact: false });
      const error = wizard.getByRole('alert');
      await read.or(error).waitFor({ timeout: 120_000 });
      if (await error.count()) throw new Error(`Storage Box read check failed: ${await error.innerText()}`);
    }
    if (create) {
      await wizard.getByLabel('Site name').fill('Vitrina production smoke fixture');
      await wizard.getByLabel('Viewer GitHub release tag').fill('v9.8.7');
      await wizard.getByLabel('Viewer archive SHA-256').fill('a'.repeat(64));
      await wizard.getByRole('button', { name: 'Review local setup' }).click();
      await wizard.getByRole('heading', { name: 'Review install' }).waitFor();
      await assert.rejects(stat(directory), { code: 'ENOENT' });
      await wizard.getByRole('button', { name: 'Request install' }).click();
      const installed = wizard.getByRole('heading', { name: 'Vitrina production smoke fixture' });
      const error = wizard.getByRole('alert');
      await installed.or(error).waitFor({ timeout: hostBuild ? 25_000 : 100_000 }).catch(async () => {
        const content = await wizard.locator('body').innerText({ timeout: 1000 }).catch(() => '');
        throw new Error(`Synthetic installation did not finish (${localPosts} local POSTs).\n${content.replaceAll(launchSecret(session.launchUrl), '[launch secret]')}`);
      });
      if (await error.count()) throw new Error(await error.innerText());
      assert.equal((await stat(join(directory, '.env'))).mode & 0o777, 0o600);
    }
    console.log(`${hostBuild ? 'Candidate' : 'Production'} wizard ${adopted ? 'adoption' : 'install'} passed in Chrome ${browser.version()}${authenticatedGitHub ? ' (public repository reads via authenticated GitHub CLI)' : ''}.`);
  }
} finally {
  await browser?.close();
  await session?.close();
  await rm(work, { force: true, recursive: true });
}
