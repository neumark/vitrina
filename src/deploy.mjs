// Stages immutable releases and explicitly switches the entry last ([VIT-25](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-25.md), [VIT-28](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-28.md), [VIT-41](../tickets/VIT-41.md)).
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readFile, writeFile, rename, lstat, realpath, mkdir, copyFile, link, unlink, mkdtemp, rm, rmdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { checkConfig, validate } from './core.mjs';
import { catalogFingerprint } from './suggestions.mjs';
import { loadOperatorConfig } from './operator.mjs';
import { checkGenericSshHost } from './ssh-host.mjs';
import { webdavTransport } from './webdav.mjs';
import { withStorageBox } from './storagebox.mjs';
import { planOKF, applyOKF } from './okf-publisher.mjs';
import { readCommittedOKF } from './committed-okf.mjs';
import pointerSchema from '../schemas/catalog-pointer.schema.json' with { type: 'json' };
import { viewerSchemas as schemas, viewerArchiveFiles, viewerFiles } from './viewer-assets.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
function verifyIndexMetadata(db, hash, okf, sqlite, releaseId) {
  const get = db.prepare('SELECT value FROM meta WHERE key=?');
  if (get.get('catalog_hash')?.value !== hash) throw new Error('Full-text database does not match catalog');
  const fields = ['okfCommit', 'okfTree', 'inventoryScannedAt'];
  if (fields.some(field => get.get(field)?.value !== okf?.[field]))
    throw new Error('SQLite OKF provenance does not match the catalog pointer');
  if (get.get('object_release')?.value !== sqlite?.releaseId ||
    (sqlite && (sqlite.catalogHash !== hash || sqlite.releaseId !== releaseId || get.get('object_format')?.value !== '1')))
    throw new Error('SQLite object release does not match the catalog pointer');
}
export const bootstrapFor = appId => Buffer.from(`<!doctype html><meta charset="utf-8"><title>Vitrina</title><script>location.replace(new URL('releases/${appId}/index.html'+location.search+location.hash,location.href))</script><noscript><a href="releases/${appId}/index.html">Open Vitrina</a></noscript>\n`);

function safePath(value) {
  if (typeof value !== 'string' || value.startsWith('/') || value.split('/').some(part => !part || part === '.' || part === '..' || part.startsWith('.')) || /[\\\x00-\x1f]/.test(value))
    throw new Error('Unsafe release asset path');
  return value;
}
async function asset(root, name) {
  safePath(name);
  const file = join(root, name), info = await lstat(file), realRoot = await realpath(root);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 64 * 1024 * 1024 || !(await realpath(file)).startsWith(realRoot + sep))
    throw new Error('Unsafe release asset: ' + name);
  const bytes = await readFile(file);
  return { name, file, bytes, digest: sha(bytes) };
}

// A pinned install must use the assets verified during archive extraction ([VIT-42](../tickets/VIT-42.md)).
async function stagedViewer(instance, dist) {
  let pin;
  try { pin = JSON.parse(await readFile(join(instance, 'viewer-release.json'), 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  const file = join(dist, '.viewer-release.json');
  const info = await lstat(file).catch(error => {
    if (error.code === 'ENOENT') throw new Error('Prepare the pinned viewer archive before deployment');
    throw error;
  });
  if (!info.isFile() || info.isSymbolicLink() || info.size > 8192) throw new Error('Unsafe staged viewer receipt');
  const staged = JSON.parse(await readFile(file, 'utf8'));
  if (pin.tag !== staged.tag || pin.sha256 !== staged.sha256) throw new Error('The prepared viewer does not match the instance pin');
  if (!staged.assets || viewerArchiveFiles.some(name => !/^[a-f0-9]{64}$/.test(staged.assets[name] || '')))
    throw new Error('Staged viewer receipt is missing verified asset digests');
  return staged.assets;
}

export async function planDeploy(configPath = 'config.json', distPath = 'dist', { appPath, operatorConfig } = {}) {
  const absolute = resolve(configPath), instance = dirname(absolute), { config } = await loadOperatorConfig(absolute, operatorConfig);
  const base = appPath || config.site.basePath;
  if (!base || !/^\/(?!\/)(?:[^?#]*\/)?$/.test(base) || base.split('/').some(part => part === '.' || part === '..'))
    throw new Error('deploy requires a reviewed --app-path /vitrina/ or site.basePath');
  const storage = config.operator?.storage;
  if (!storage) throw new Error('operator.storage is required for deploy');
  const dist = resolve(distPath), distInfo = await lstat(dist);
  if (!distInfo.isDirectory() || distInfo.isSymbolicLink()) throw new Error('Unsafe dist root');
  const pinnedAssets = await stagedViewer(instance, dist);
  const publicConfig = JSON.parse(await readFile(join(dist, 'config.json'), 'utf8'));
  if (publicConfig.operator) throw new Error('Operator settings in browser config');
  if (config.site.basePath && publicConfig.site?.basePath !== config.site.basePath) throw new Error('Staged app base path differs from instance config');
  if (publicConfig.site?.caseCollection !== config.site.caseCollection) throw new Error('Display case changed. Prepare the viewer and catalog before deploying.');
  const pointer = validate(pointerSchema, JSON.parse(await readFile(join(dist, 'data/current.json'), 'utf8')));
  if (!pointer.okf || !pointer.sqlite) throw new Error('Deploy requires a committed OKF SQLite index');
  readCommittedOKF(instance, pointer.okf);
  if ((config.fullText?.transcripts || pointer.okf || pointer.sqlite) && !pointer.fullTextUrl) throw new Error('SQLite search release is missing');
  const keys = ['catalogUrl', 'suggestionsUrl', 'browseUrl', ...(pointer.fullTextUrl ? ['fullTextUrl'] : [])];
  const releaseIds = new Set(), dataNames = [];
  for (const field of keys) {
    const path = safePath(pointer[field]);
    const match = /^releases\/([\w-]+)\/([\w.-]+)$/.exec(path);
    if (!match) throw new Error('Invalid release pointer path');
    releaseIds.add(match[1]); dataNames.push(path);
  }
  if (releaseIds.size !== 1) throw new Error('Mixed data release IDs');
  const dataId = [...releaseIds][0];
  const data = [];
  for (const name of dataNames) data.push(await asset(join(dist, 'data'), name));
  const catalog = validate('catalog', JSON.parse(data.find(item => item.name === pointer.catalogUrl).bytes.toString('utf8')));
  const hash = await catalogFingerprint(catalog, config);
  for (const field of ['suggestionsUrl', 'browseUrl']) {
    const index = JSON.parse(data.find(item => item.name === pointer[field]).bytes.toString('utf8'));
    if (index.catalogHash !== hash) throw new Error(`${field} does not match the catalog`);
  }
  if (pointer.fullTextUrl) {
    const { DatabaseSync } = await import('node:sqlite').catch(() => { throw new Error('Full-text deploy verification requires node:sqlite'); });
    const db = new DatabaseSync(join(dist, 'data', pointer.fullTextUrl), { readOnly: true });
    try { verifyIndexMetadata(db, hash, pointer.okf, pointer.sqlite, dataId); }
    finally { db.close(); }
  }
  const prefix = base.replace(/\/$/, '');
  const pinnedPointer = Buffer.from(JSON.stringify({ version: 1,
    catalogUrl: 'catalog.json', suggestionsUrl: 'suggestions.json', browseUrl: 'browse.json',
    ...(pointer.fullTextUrl ? { fullTextUrl: 'fulltext.sqlite' } : {}),
    ...(pointer.okf ? { okf: pointer.okf } : {}),
    ...(pointer.sqlite ? { sqlite: pointer.sqlite } : {}),
  }, null, 2) + '\n');
  data.push({ name: `releases/${dataId}/current.json`, file: null, bytes: pinnedPointer, digest: sha(pinnedPointer) });
  const appNames = [...viewerFiles, 'config.json', ...schemas];
  if (typeof config.metadataSchema === 'string' && !/^[a-z][a-z0-9+.-]*:/i.test(config.metadataSchema)) appNames.push(safePath(config.metadataSchema));
  appNames.push('index.html');
  const app = [];
  for (const name of [...new Set(appNames)]) {
    const item = await asset(dist, name);
    if (pinnedAssets && viewerArchiveFiles.includes(name) && item.digest !== pinnedAssets[name])
      throw new Error('Prepared viewer asset was modified: ' + name);
    if (name === 'config.json') {
      item.bytes = Buffer.from(JSON.stringify({ ...publicConfig, catalogUrl: `${prefix}/data/releases/${dataId}/current.json` }, null, 2) + '\n');
      item.digest = sha(item.bytes);
      item.file = null;
    }
    app.push(item);
  }
  const appHash = createHash('sha256');
  for (const item of app) appHash.update(item.name + '\0' + item.digest + '\n');
  const appId = appHash.digest('hex').slice(0, 24);
  const entries = [
    ...data.map(item => ({ ...item, remote: `${prefix}/data/${item.name}` })),
    ...app.map(item => ({ ...item, remote: `${prefix}/releases/${appId}/${item.name}` })),
  ];
  const entryPoint = `${prefix}/index.html`;
  const bootstrap = bootstrapFor(appId);
  return { appId, dataId, catalogHash: hash, entries, entryPoint, bootstrap, okf: pointer.okf, hostNeutral: Boolean(config.site.basePath), configuredBase: config.site.basePath, storage: storage.type === 'local' ? { ...storage, root: resolve(instance, storage.root) } : storage, activated: false };
}

function run(command, args) {
  return new Promise((ok, no) => {
    // Remote paths below are already shell-quoted, including for rsync >= 3.2.4.
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false, timeout: 120000,
      env: { ...process.env, RSYNC_OLD_ARGS: '1' } });
    let stderr = '';
    child.stdout.on('data', () => {});
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', no);
    child.on('close', code => code === 0 ? ok() : no(new Error(`${command} failed (${code}): ${stderr.slice(0, 300)}`)));
  });
}

export function deployTransport(storage, instance) {
  if (storage.type === 'webdav') return webdavTransport(storage, instance);
  if (storage.type === 'local') {
    const root = resolve(storage.root);
    async function safeDirectory(path) {
      let directory = root;
      for (const part of path.slice(1).split('/').slice(0, -1)) {
        directory = join(directory, part);
        try { const info = await lstat(directory); if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Unsafe storage directory'); }
        catch (error) { if (error.code === 'ENOENT') await mkdir(directory); else throw error; }
      }
    }
    return {
      async read(path) {
        const info = await lstat(root);
        if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Unsafe storage root');
        const file = join(root, path.slice(1));
        try { const target = await lstat(file); if (!target.isFile() || target.isSymbolicLink() || !(await realpath(file)).startsWith(await realpath(root) + sep)) throw new Error('Unsafe remote asset'); return await readFile(file); }
        catch (error) { if (error.code === 'ENOENT') return null; throw error; }
      },
      async writeImmutable(path, source) {
        const target = join(root, path.slice(1));
        await safeDirectory(path);
        const temp = target + '.' + process.pid + '.uploading';
        if (Buffer.isBuffer(source)) await writeFile(temp, source, { flag: 'wx' });
        else await copyFile(source, temp, constants.COPYFILE_EXCL);
        try { await link(temp, target); } finally { await unlink(temp); }
      },
      async writeMutable(path, bytes) {
        const target = join(root, path.slice(1)), temp = target + '.' + process.pid + '.uploading';
        await safeDirectory(path);
        await writeFile(temp, bytes, { flag: 'wx' });
        try { await rename(temp, target); } finally { await rm(temp, { force: true }); }
      },
      async removeOwned(path) { await unlink(join(root, path.slice(1))); },
      async removeEmpty(path) { await rmdir(join(root, path.slice(1))); },
    };
  }
  const [host, base, extra] = storage.remote.split(':');
  checkGenericSshHost(host);
  if (extra || !/^[\w.-]+$/.test(host || '') || !/^[\w/.-]+$/.test(base || '') || base.startsWith('/') || base.split('/').some(part => part === '.' || part === '..')) throw new Error('Unsafe deploy remote');
  const remote = path => `${host}:${quote(base.replace(/\/$/, '') + path)}`;
  const ssh = `ssh -o BatchMode=yes -o ConnectTimeout=8 -p ${storage.sshPort}`;
  return {
    async read(path) {
      const work = await mkdtemp(join(tmpdir(), 'vitrina-deploy-read-'));
      try {
        const dest = join(work, 'asset');
        try { await run('rsync', ['-rt', '-e', ssh, '--', remote(path), dest]); }
        catch (error) { if (/failed \(23\):.*(?:link_stat|change_dir|\(l\)stat).*No such file or directory/s.test(error.message)) return null; throw error; }
        return await readFile(dest);
      } finally { await rm(work, { recursive: true, force: true }); }
    },
    async writeImmutable(path, source) {
      await run('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '-p', String(storage.sshPort), host, 'mkdir -p ' + quote(base.replace(/\/$/, '') + dirname(path))]);
      const work = Buffer.isBuffer(source) ? await mkdtemp(join(tmpdir(), 'vitrina-deploy-write-')) : null;
      try {
        const file = work ? join(work, 'asset') : source;
        if (work) await writeFile(file, source);
        await run('rsync', ['-rlt', '--ignore-existing', '-e', ssh, '--', file, remote(path)]);
      } finally { if (work) await rm(work, { recursive: true, force: true }); }
    },
    async writeMutable(path, bytes) {
      await run('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '-p', String(storage.sshPort), host, 'mkdir -p ' + quote(base.replace(/\/$/, '') + dirname(path))]);
      const work = await mkdtemp(join(tmpdir(), 'vitrina-deploy-pointer-'));
      try {
        const file = join(work, 'index.html');
        await writeFile(file, bytes);
        await run('rsync', ['-rltI', '-e', ssh, '--', file, remote(path)]);
      } finally { await rm(work, { recursive: true, force: true }); }
    },
    async removeOwned(path) {
      await run('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '-p', String(storage.sshPort), host, 'rm ' + quote(base.replace(/\/$/, '') + path)]);
    },
    async removeEmpty(path) {
      await run('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '-p', String(storage.sshPort), host, 'rmdir ' + quote(base.replace(/\/$/, '') + path)]);
    },
  };
}

export class ChangedReleaseReview extends Error {}

export async function deploy(configPath, distPath, options = {}) {
  if (options.apply && options.requireReview && !options.expectedReview)
    throw new Error('Review the deployment plan and supply its --review digest before applying');
  const instance = dirname(resolve(configPath));
  const plan = await planDeploy(configPath, distPath, options);
  if (!options.remote && plan.storage.type === 'storagebox')
    return withStorageBox(plan.storage, instance, remote => publishPlan(instance, plan, options, remote));
  return publishPlan(instance, plan, options, options.remote || await deployTransport(plan.storage, instance));
}

async function publishPlan(instance, plan, options, remote) {
  if (options.activate && !plan.hostNeutral) throw new Error('Live activation requires host-neutral site.basePath');
  if (options.activate && options.appPath && options.appPath !== plan.configuredBase) throw new Error('Live activation path differs from site.basePath');
  const changes = [];
  for (const item of plan.entries) {
    const before = await remote.read(item.remote);
    if (before && sha(before) !== item.digest) throw new Error('Immutable remote release conflict: ' + item.remote);
    changes.push({ ...item, present: Boolean(before) });
  }
  const previous = options.activate ? await remote.read(plan.entryPoint) : undefined;
  if (options.expectedEntryHash !== undefined && (previous && sha(previous)) !== options.expectedEntryHash)
    throw new Error('Release base changed');
  const previousAppId = previous && /releases\/([a-f0-9]{24})\/index\.html/.exec(Buffer.from(previous).toString('utf8'))?.[1] || null;
  const committed = options.activate && plan.okf ? readCommittedOKF(instance, plan.okf) : undefined;
  const okf = options.activate ? await planOKF(instance, remote, options.okfNames, committed) : null;
  const review = sha(JSON.stringify({
    entry: plan.entryPoint, storage: plan.storage,
    previous: previous ? sha(previous) : null,
    assets: changes.map(item => [item.remote, item.digest]),
    notes: okf?.changes.map(change => [change.path, change.digest, change.before === null ? null : sha(change.before)]),
  }));
  if (options.expectedReview && options.expectedReview !== review) throw new ChangedReleaseReview('Deployment plan changed; review it again');
  if (!options.apply) return { dryRun: true, appId: plan.appId, dataId: plan.dataId, review, paths: changes.filter(item => !item.present).map(item => item.remote), ...(options.activate ? { entryPoint: plan.entryPoint, okfPaths: okf.changes.filter(item => item.changed).map(item => item.path) } : {}), ...(options.includeTarget ? { target: plan.storage } : {}), activated: false };
  const staged = [];
  for (const item of changes) {
    if (sha(item.file ? await readFile(item.file) : item.bytes) !== item.digest) throw new Error('Local release asset changed: ' + item.name);
    const current = await remote.read(item.remote);
    if (current && sha(current) !== item.digest) throw new Error('Concurrent remote release conflict: ' + item.remote);
    if (!current) {
      await remote.writeImmutable(item.remote, item.file || item.bytes);
      const verified = await remote.read(item.remote);
      if (!verified || sha(verified) !== item.digest) throw new Error('Release verification failed: ' + item.remote);
      staged.push(item.remote);
    }
  }
  if (!options.activate) return { appId: plan.appId, dataId: plan.dataId, staged, activated: false };
  const publishing = committed ? readCommittedOKF(instance, plan.okf) : undefined;
  const publishedOKF = await applyOKF(instance, remote, options.okfNames, publishing, options.expectedReview ? okf : undefined);
  const current = await remote.read(plan.entryPoint);
  const same = (a, b) => a === null || b === null ? a === b : Buffer.from(a).equals(Buffer.from(b));
  if (!same(current, previous)) throw new Error('Live entry point changed concurrently; immutable assets remain staged');
  try {
    await remote.writeMutable(plan.entryPoint, plan.bootstrap);
    if (!same(await remote.read(plan.entryPoint), plan.bootstrap)) throw new Error('Entry-point verification failed');
  } catch (error) {
    try {
      const observed = await remote.read(plan.entryPoint);
      if (!same(observed, previous)) {
        if (!same(observed, plan.bootstrap)) throw new Error('Unrecognized concurrent entry-point change');
        if (previous === null) await remote.removeOwned(plan.entryPoint);
        else await remote.writeMutable(plan.entryPoint, previous);
      }
      if (!same(await remote.read(plan.entryPoint), previous)) throw new Error('Rollback verification failed');
    } catch { throw new Error('Activation and rollback failed; inspect only ' + plan.entryPoint); }
    throw new Error('Activation failed and previous entry point was restored: ' + error.message);
  }
  return { appId: plan.appId, previousAppId, dataId: plan.dataId, staged, publishedOKF: publishedOKF.published, entryPoint: plan.entryPoint, activated: true };
}

export async function rollback(configPath, appId, options = {}) {
  if (options.apply && options.requireReview && !options.expectedReview)
    throw new Error('Review the rollback plan and supply its --review digest before applying');
  if (!/^[a-f0-9]{24}$/.test(appId || '')) throw new Error('Rollback requires a reviewed 24-character app release ID');
  const { config, root } = await loadOperatorConfig(configPath, options.operatorConfig);
  const base = config.site.basePath;
  if (!base) throw new Error('Rollback requires host-neutral site.basePath');
  const target = config.operator.storage.type === 'local'
    ? { ...config.operator.storage, root: resolve(root, config.operator.storage.root) } : config.operator.storage;
  if (!options.remote && target.type === 'storagebox')
    return withStorageBox(target, root, remote => restoreRelease(appId, options, base, target, remote));
  return restoreRelease(appId, options, base, target, options.remote || await deployTransport(target, root));
}

async function restoreRelease(appId, options, base, target, remote) {
  const prefix = base.replace(/\/$/, ''), entryPoint = `${prefix}/index.html`;
  const appBase = `${prefix}/releases/${appId}`;
  const readRequired = async path => {
    const bytes = await remote.read(path);
    if (bytes === null) throw new Error('Retained release asset missing: ' + path);
    return bytes;
  };
  const targetConfig = checkConfig(JSON.parse((await readRequired(appBase + '/config.json')).toString('utf8')));
  if (targetConfig.site.basePath !== base) throw new Error('Retained app base path differs');
  const match = new RegExp('^' + prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/data/releases/([\\w-]+)/current\\.json$').exec(targetConfig.catalogUrl || '');
  if (!match) throw new Error('Retained app does not pin an immutable data release');
  const dataBase = `${prefix}/data/releases/${match[1]}`;
  const pointer = validate(pointerSchema, JSON.parse((await readRequired(dataBase + '/current.json')).toString('utf8')));
  if (pointer.catalogUrl !== 'catalog.json' || pointer.suggestionsUrl !== 'suggestions.json' || pointer.browseUrl !== 'browse.json' || ((targetConfig.fullText?.transcripts || pointer.okf || pointer.sqlite || pointer.fullTextUrl) && pointer.fullTextUrl !== 'fulltext.sqlite'))
    throw new Error('Retained data pointer is invalid');
  const catalog = validate('catalog', JSON.parse((await readRequired(dataBase + '/catalog.json')).toString('utf8')));
  const hash = await catalogFingerprint(catalog, targetConfig);
  for (const name of ['suggestions.json', 'browse.json']) {
    const index = JSON.parse((await readRequired(dataBase + '/' + name)).toString('utf8'));
    if (index.catalogHash !== hash) throw new Error('Retained index does not match catalog');
  }
  if (pointer.fullTextUrl) {
    const bytes = await readRequired(dataBase + '/fulltext.sqlite');
    const work = await mkdtemp(join(tmpdir(), 'vitrina-rollback-db-'));
    try {
      const file = join(work, 'fulltext.sqlite');
      await writeFile(file, bytes);
      const { DatabaseSync } = await import('node:sqlite');
      const db = new DatabaseSync(file, { readOnly: true });
      try { verifyIndexMetadata(db, hash, pointer.okf, pointer.sqlite, match[1]); }
      finally { db.close(); }
    } finally { await rm(work, { recursive: true, force: true }); }
  }
  const appAssets = [...viewerFiles, 'config.json', ...schemas];
  if (typeof targetConfig.metadataSchema === 'string' && !/^[a-z][a-z0-9+.-]*:/i.test(targetConfig.metadataSchema)) appAssets.push(safePath(targetConfig.metadataSchema));
  appAssets.push('index.html');
  const appHash = createHash('sha256');
  for (const name of appAssets) appHash.update(name + '\0' + sha(await readRequired(appBase + '/' + name)) + '\n');
  if (appHash.digest('hex').slice(0, 24) !== appId) throw new Error('Retained app assets do not match release ID');
  const desired = bootstrapFor(appId), previous = await remote.read(entryPoint);
  const review = sha(JSON.stringify({ entryPoint, appId, storage: target, previous: previous ? sha(previous) : null }));
  if (options.expectedReview && options.expectedReview !== review) throw new ChangedReleaseReview('Rollback plan changed; review it again');
  const same = (a, b) => a === null || b === null ? a === b : Buffer.from(a).equals(Buffer.from(b));
  if (!options.apply) return { dryRun: true, appId, dataId: match[1], entryPoint, review, checkedAssets: appAssets.length + 4 + Number(Boolean(pointer.fullTextUrl)), ...(options.includeTarget ? { target } : {}), activated: false };
  if (same(previous, desired)) return { appId, dataId: match[1], entryPoint, alreadyActive: true, activated: true };
  if (!same(await remote.read(entryPoint), previous)) throw new Error('Live entry point changed concurrently');
  try {
    await remote.writeMutable(entryPoint, desired);
    if (!same(await remote.read(entryPoint), desired)) throw new Error('Rollback entry verification failed');
  } catch (error) {
    try {
      const observed = await remote.read(entryPoint);
      if (!same(observed, previous)) {
        if (!same(observed, desired)) throw new Error('Unrecognized concurrent entry-point change');
        if (previous === null) await remote.removeOwned(entryPoint);
        else await remote.writeMutable(entryPoint, previous);
      }
      if (!same(await remote.read(entryPoint), previous)) throw new Error('Prior entry verification failed');
    } catch { throw new Error('Rollback switch and restoration both failed; inspect only ' + entryPoint); }
    throw new Error('Rollback switch failed; prior entry restored: ' + error.message);
  }
  return { appId, dataId: match[1], entryPoint, activated: true };
}
