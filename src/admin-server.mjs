// Instance-scoped loopback endpoint for the immediately.run host ([VIT-45](../tickets/VIT-45.md)).
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { resolve, join } from 'node:path';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { inspectInstance, scaffoldInstance, refreshInstance } from './instance.mjs';
import { deploy, rollback } from './deploy.mjs';
import { readInstallation } from './node-tools.mjs';
import { loadCatalog } from './catalog.mjs';
import { readCommittedOKF } from './committed-okf.mjs';
import { buildIndex } from './indexer.mjs';
import pkg from '../package.json' with { type: 'json' };

const mediator = 'https://immediately-run-devbridge.web.app';
const route = '/vitrina/v1/admin';
const maxBody = 32 * 1024;
const expires = 5 * 60_000;
const revisionPattern = /^[a-f0-9]{40}$/;

async function jsonBody(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > maxBody) throw new Error('Request is too large');
    chunks.push(chunk);
  }
  const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!payload || payload.version !== 1 || typeof payload.operation !== 'string')
    throw new Error('Unsupported Vitrina admin protocol');
  return payload;
}

function installSettings(input) {
  const { name, appPath, libraryPath, accent, viewerTag, viewerSha256 } = input || {};
  if (typeof name !== 'string' || name.trim().length === 0 || name.length > 200 ||
    !/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(appPath) || !/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(libraryPath))
    throw new Error('Enter a site name and root-relative directory paths, ending in /');
  return {
    config: {
      version: 1, site: { name, basePath: appPath, ...(accent ? { colors: { accent } } : {}) },
      libraryUrl: libraryPath, directorySources: [{ id: 'storage', type: 'apache', url: libraryPath }],
      inventory: 'storage',
    },
    viewer: { tag: viewerTag, sha256: viewerSha256 },
  };
}

export async function startAdminServer({ directory, mode, baseURL, packageArchive, readOnly = false } = {}) {
  if (!['install', 'admin'].includes(mode)) throw new Error('Invalid admin mode');
  const root = resolve(directory), configPath = join(root, 'config.json'), dist = join(root, 'dist');
  const token = randomBytes(32).toString('base64url');
  const expected = Buffer.from(`Bearer ${token}`);
  let proposal, busy = false, currentMode = mode;
  const review = (operation, input, plan) => {
    const approval = randomBytes(24).toString('base64url');
    proposal = { operation, input, plan, approval, until: Date.now() + expires };
    return { approval, plan };
  };
  const consume = (operation, approval) => {
    if (proposal?.operation !== operation || proposal.approval !== approval || proposal.until < Date.now())
      throw new Error('Approval is missing or expired; review the plan again');
    const selected = proposal;
    proposal = undefined;
    return selected;
  };
  async function operation({ operation: action, input }) {
    if (action === 'status') return { version: 1, mode: currentMode, root,
      ...(currentMode === 'admin' ? await inspectInstance(root) : {}),
    };
    if (readOnly && !['check-sources', 'check-inventory', 'index-status'].includes(action))
      throw new Error('This session allows read-only inspection');
    if (currentMode === 'install') {
      if (action === 'plan-install') {
        const settings = installSettings(input);
        return review('install', settings, await scaffoldInstance(root, settings));
      }
      if (action === 'install') {
        const selected = consume('install', input?.approval);
        const result = await scaffoldInstance(root, selected.input, { apply: true, packageArchive });
        currentMode = 'admin';
        return result;
      }
      throw new Error('This operation requires an installed instance');
    }
    if (action === 'check-sources') {
      const { config, configURL, fetcher } = await readInstallation(configPath, undefined, baseURL);
      const catalog = await loadCatalog(config, configURL, { fetcher, strict: true });
      return { readAccess: true, files: catalog.items.length };
    }
    if (action === 'check-inventory') {
      const result = await buildIndex(configPath, join(dist, 'data'), { dryRun: true, committedOKF: true });
      return { files: result.items, okfCommit: result.okfCommit, dirtyOKF: result.dirtyOKF };
    }
    if (action === 'refresh') {
      proposal = undefined;
      return refreshInstance(root);
    }
    if (action === 'index-status') {
      const { okf } = JSON.parse(await readFile(join(dist, 'data/current.json'), 'utf8'));
      if (!okf) return { indexed: false };
      const current = readCommittedOKF(root);
      return { indexed: true, ...okf, staleOKF: okf.okfTree !== current.okfTree, dirtyOKF: current.dirty };
    }
    if (action === 'plan-deploy') return review('deploy', null, await deploy(configPath, dist, { activate: true }));
    if (action === 'plan-stage') return review('stage', null, await deploy(configPath, dist));
    if (action === 'stage') {
      const selected = consume('stage', input?.approval);
      return deploy(configPath, dist, { apply: true, expectedReview: selected.plan.review });
    }
    if (action === 'deploy') {
      const selected = consume('deploy', input?.approval);
      return deploy(configPath, dist, { apply: true, activate: true, expectedReview: selected.plan.review });
    }
    if (action === 'plan-rollback') return review('rollback', input?.appId, await rollback(configPath, input?.appId));
    if (action === 'rollback') {
      const selected = consume('rollback', input?.approval);
      return rollback(configPath, selected.input, { apply: true, expectedReview: selected.plan.review });
    }
    throw new Error('Unknown Vitrina admin operation');
  }

  const server = createServer({ headersTimeout: 5000, requestTimeout: 10_000 }, async (request, response) => {
    const send = (status, data) => response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    if (request.headers.host !== new URL(endpoint).host || request.headers.origin !== mediator)
      return send(403, { error: 'Unexpected Host or Origin' });
    response.setHeader('Access-Control-Allow-Origin', mediator);
    response.setHeader('Cache-Control', 'no-store');
    if (request.url !== route) return send(404, { error: 'Unknown Vitrina admin route' });
    if (request.method === 'OPTIONS') {
      return response.writeHead(204, {
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'authorization, content-type',
        'Access-Control-Allow-Private-Network': 'true',
      }).end();
    }
    const actual = Buffer.from(request.headers.authorization || '');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return send(401, { error: 'Invalid Vitrina session' });
    if (request.method !== 'POST' || request.headers['content-type']?.split(';')[0] !== 'application/json')
      return send(405, { error: 'Vitrina admin requires POST JSON' });
    if (busy) return send(409, { error: 'An admin operation is already running' });
    if (Number(request.headers['content-length']) > maxBody) return send(413, { error: 'Request is too large' });
    busy = true;
    try { send(200, await operation(await jsonBody(request))); }
    catch (error) { send(400, { error: error.message }); }
    finally { busy = false; }
  });
  let endpoint;
  await new Promise((ok, no) => {
    server.once('error', no);
    server.listen(0, '127.0.0.1', ok);
  });
  endpoint = `http://127.0.0.1:${server.address().port}`;
  return { endpoint, token, close: () => new Promise(ok => server.close(ok)) };
}

export async function resolveAdminRevision(version, fetcher = fetch) {
  const url = `https://registry.npmjs.org/@neumark%2fvitrina/${encodeURIComponent(version)}`;
  const response = await fetcher(url, { signal: AbortSignal.timeout(10_000), redirect: 'error' });
  if (!response.ok) throw new Error('Cannot resolve the admin bundle for this published CLI version');
  const release = await response.json();
  if (release.name !== '@neumark/vitrina' || release.version !== version || !revisionPattern.test(release.gitHead || ''))
    throw new Error('The published CLI does not have a usable admin bundle pin');
  return release.gitHead;
}

export async function launchAdmin(options) {
  const revision = options.revision || await resolveAdminRevision(pkg.version);
  if (!revisionPattern.test(revision)) throw new Error('Use an exact Git commit for --bundle-ref');
  const session = await startAdminServer(options);
  const url = `https://immediately.run/present/github/neumark/vitrina/${revision}/bundle/admin/` +
    '#' + new URLSearchParams({ 'ir-endpoint': session.endpoint, 'ir-token': session.token });
  console.log(`Open the Vitrina admin wizard:\n${url}\nKeep this process running. Press Ctrl-C to disconnect.`);
  const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'rundll32' : 'xdg-open';
  const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', url] : [url];
  const opener = spawn(command, args, { stdio: 'ignore' });
  opener.on('error', () => { /* The operator can open the printed URL. */ });
  opener.unref();
}
