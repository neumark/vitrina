// Instance-scoped loopback endpoint for the immediately.run host ([VIT-45](../tickets/VIT-45.md)).
// The protocol (wire, bounds, lifetimes, launch link) is @immediately-run/cli/companion's;
// this module supplies Vitrina's methods and its preview-then-confirm rules.
import { resolve, join } from 'node:path';
import { readFile } from 'node:fs/promises';
import {
  CompanionRefusal, confirmInTerminal, createApprovalStore, createCompanion, openInBrowser,
} from '@immediately-run/cli/companion';
import { companionDescriptor } from '../admin/src/companion-contract.mjs';
import { inspectInstance, scaffoldInstance, refreshInstance } from './instance.mjs';
import { ChangedReleaseReview, deploy, rollback } from './deploy.mjs';
import { readInstallation } from './node-tools.mjs';
import { loadCatalog } from './catalog.mjs';
import { readCommittedOKF } from './committed-okf.mjs';
import { buildIndex } from './indexer.mjs';
import pkg from '../package.json' with { type: 'json' };

const expires = 5 * 60_000;
const revisionPattern = /^[a-f0-9]{40}$/;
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
  let currentMode = mode;
  const approvals = createApprovalStore({ ttlMs: expires });
  const review = (operation, input, { review: digest, target, ...plan }) => {
    const approval = approvals.propose(operation, { input, plan, digest, target, until: performance.now() + expires });
    return { approval, plan };
  };
  const consume = async (operation, approval, signal) => {
    const selected = approvals.consume(operation, approval);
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
      approvals.clear();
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
  const handle = async (params, { method, signal }) => {
    try {
      return await operation(method.slice('vitrina.'.length), params, signal);
    } catch (error) {
      if (error instanceof ChangedReleaseReview)
        throw new CompanionRefusal('conflict', 'The release plan changed; review it again');
      throw error;
    }
  };
  return createCompanion({
    descriptor: { schemaVersion: 1, methods },
    handlers: Object.fromEntries(methods.map(({ method }) => [method, handle])),
    stage: { repository, commit: revision, bundlePath },
    host: launchHost,
    onClose: () => approvals.clear(),
  });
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
  const session = await startAdminServer({
    ...options, revision, confirmEffect: (effect, signal) => confirmInTerminal(effect.operation, effect, signal),
  });
  console.log(`Open the Vitrina admin wizard (keep this launch link private):\n${session.launchUrl}\nKeep this process running. Press Ctrl-C to disconnect.`);
  openInBrowser(session.launchUrl);
}
