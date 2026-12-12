// Instance-scoped loopback endpoint for the immediately.run host ([VIT-45](../tickets/VIT-45.md)).
import { randomBytes } from 'node:crypto';
import { resolve, join } from 'node:path';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import Ajv from 'ajv';
import { companionDescriptor } from '../admin/src/companion-contract.mjs';
import { CompanionRefusal, listenCompanion } from './companion-server.mjs';
import { inspectInstance, scaffoldInstance, refreshInstance } from './instance.mjs';
import { ChangedReleaseReview, deploy, rollback } from './deploy.mjs';
import { readInstallation } from './node-tools.mjs';
import { loadCatalog } from './catalog.mjs';
import { readCommittedOKF } from './committed-okf.mjs';
import { buildIndex } from './indexer.mjs';
import pkg from '../package.json' with { type: 'json' };

const expires = 5 * 60_000;
const revisionPattern = /^[a-f0-9]{40}$/;
const ajv = new Ajv();
const validators = new Map(companionDescriptor.methods.map(({ method, paramsSchema, resultSchema }) =>
  [method, { params: ajv.compile(paramsSchema), result: ajv.compile(resultSchema) }]));
const bundlePath = '/admin/';
const repository = 'neumark/vitrina';
const productionHost = 'https://immediately.run';
const localHost = 'https://local.immediately.run';
const readMethods = new Set(['vitrina.status', 'vitrina.check-sources', 'vitrina.check-inventory', 'vitrina.index-status']);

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

export async function startAdminServer({
  directory, mode, baseURL, packageArchive, revision, host = productionHost, readOnly = false, confirmEffect = async () => false,
} = {}) {
  if (!['install', 'admin'].includes(mode)) throw new Error('Invalid admin mode');
  if (!revisionPattern.test(revision || '')) throw new Error('An exact Vitrina bundle commit is required');
  const launchHost = host.replace(/\/$/, '');
  if (launchHost !== productionHost && launchHost !== localHost) throw new Error('Use https://immediately.run or https://local.immediately.run');
  const root = resolve(directory), configPath = join(root, 'config.json'), dist = join(root, 'dist');
  let proposal, currentMode = mode;
  const review = (operation, input, { review: digest, target, ...plan }) => {
    const approval = randomBytes(24).toString('base64url');
    proposal = { operation, input, plan, digest, target, approval, until: performance.now() + expires };
    return { approval, plan };
  };
  const consume = async (operation, approval, signal) => {
    if (proposal?.operation !== operation || proposal.approval !== approval || proposal.until < performance.now())
      throw new CompanionRefusal('forbidden', 'Preview is missing or expired; review the plan again');
    const selected = proposal;
    proposal = undefined;
    const confirmed = await confirmEffect({
      operation, ...selected.plan, target: selected.target, digest: selected.digest,
      ...(operation === 'install' ? { config: selected.input.config, packageVersion: pkg.version } : {}),
    }, signal);
    if (!confirmed || signal.aborted || selected.until < performance.now())
      throw new CompanionRefusal('cancelled', 'Vitrina terminal approval was declined or expired');
    return selected;
  };
  async function operation(action, input, signal) {
    if (action === 'status') return { version: 1, mode: currentMode, root,
      ...(currentMode === 'admin' ? await inspectInstance(root) : {}),
    };
    if (currentMode === 'install') {
      if (action === 'plan-install') {
        const settings = installSettings(input);
        return review('install', settings, await scaffoldInstance(root, settings));
      }
      if (action === 'install') {
        const selected = await consume('install', input.approval, signal);
        const result = await scaffoldInstance(selected.plan.root, selected.input, { apply: true, packageArchive });
        currentMode = 'admin';
        return result;
      }
      throw new CompanionRefusal('forbidden', 'This operation requires an installed instance');
    }
    if (action === 'check-sources') {
      const { config, configURL, fetcher } = await readInstallation(configPath, undefined, baseURL);
      const catalog = await loadCatalog(config, configURL, { fetcher, strict: true });
      return { readAccess: true, files: catalog.items.length };
    }
    if (action === 'check-inventory') {
      const result = await buildIndex(configPath, join(dist, 'data'), { dryRun: true, committedOKF: true });
      return { files: result.items, okfCommit: result.okfCommit, okfTree: result.okfTree,
        inventoryScannedAt: result.inventoryScannedAt, dirtyOKF: result.dirtyOKF };
    }
    if (action === 'refresh') {
      proposal = undefined;
      return refreshInstance(root);
    }
    if (action === 'index-status') {
      const { okf } = await readFile(join(dist, 'data/current.json'), 'utf8').then(JSON.parse, error => {
        if (error.code === 'ENOENT') return {};
        throw error;
      });
      if (!okf) return { indexed: false };
      const current = readCommittedOKF(root);
      return { indexed: true, ...okf, staleOKF: okf.okfTree !== current.okfTree, dirtyOKF: current.dirty };
    }
    if (action === 'plan-deploy') return review('deploy', null, await deploy(configPath, dist, { activate: true, includeTarget: true }));
    if (action === 'plan-stage') return review('stage', null, await deploy(configPath, dist, { includeTarget: true }));
    if (action === 'stage') {
      const selected = await consume('stage', input.approval, signal);
      return deploy(configPath, dist, { apply: true, expectedReview: selected.digest });
    }
    if (action === 'deploy') {
      const selected = await consume('deploy', input.approval, signal);
      return deploy(configPath, dist, { apply: true, activate: true, expectedReview: selected.digest });
    }
    if (action === 'plan-rollback') return review('rollback', input.appId, await rollback(configPath, input.appId, { includeTarget: true }));
    if (action === 'rollback') {
      const selected = await consume('rollback', input.approval, signal);
      return rollback(configPath, selected.input, { apply: true, expectedReview: selected.digest });
    }
    throw new CompanionRefusal('forbidden', 'This operation is unavailable for an installed instance');
  }

  const methods = companionDescriptor.methods.filter(({ method }) => !readOnly || readMethods.has(method));
  const session = await listenCompanion({
    stage: { provider: 'github', repository, commit: revision, bundlePath },
    descriptor: { schemaVersion: 1, methods },
    mediator: launchHost === localHost ? 'https://sandbox.local.immediately.run' : undefined,
    validateParams: (method, params) => validators.get(method).params(params),
    async invoke(method, params, signal) {
      try {
        const data = await operation(method.slice('vitrina.'.length), params, signal);
        if (!validators.get(method).result(data)) throw new Error('Vitrina returned an invalid result');
        return data;
      } catch (error) {
        if (error instanceof ChangedReleaseReview)
          throw new CompanionRefusal('conflict', 'The release plan changed; review it again');
        throw error;
      }
    },
    onClose: () => { proposal = undefined; },
  });
  return { ...session, host: launchHost };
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

export function adminLaunchURL({ stage, origin, launchId, secret, host = productionHost }) {
  const locator = new URLSearchParams({ 'ir-companion': JSON.stringify({ version: 1, origin, launchId, secret }) });
  return `${host}/present/github/${stage.repository}/${stage.commit}/bundle${stage.bundlePath}#${locator}`;
}

async function confirmInTerminal(effect, signal) {
  if (!process.stdin.isTTY || !process.stdout.isTTY || signal.aborted) return false;
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const details = JSON.stringify(effect, null, 2).replace(/[\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g,
    char => '\\u' + char.charCodeAt(0).toString(16));
  try {
    console.log(`\nVitrina effect awaiting approval:\n${details}`);
    const answer = await prompt.question(`Type ${effect.operation} to approve, or press Enter to decline: `, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
    });
    return answer === effect.operation;
  } catch {
    return false;
  } finally {
    prompt.close();
  }
}

export async function launchAdmin(options) {
  const revision = options.revision || await resolveAdminRevision(pkg.version);
  if (!revisionPattern.test(revision)) throw new Error('Use an exact Git commit for --bundle-ref');
  const session = await startAdminServer({ ...options, revision, confirmEffect: confirmInTerminal });
  const url = adminLaunchURL(session);
  console.log(`Open the Vitrina admin wizard (keep this launch link private):\n${url}\nKeep this process running. Press Ctrl-C to disconnect.`);
  const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'rundll32' : 'xdg-open';
  const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', url] : [url];
  const opener = spawn(command, args, { stdio: 'ignore' });
  opener.on('error', () => { /* The operator can open the printed URL. */ });
  opener.unref();
}
