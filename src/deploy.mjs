// Stages immutable app/data releases without activating a live site ([VIT-25](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-25.md)).
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readFile, lstat, realpath, mkdir, copyFile, link, unlink, mkdtemp, rm } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { validate } from './core.mjs';
import { catalogFingerprint } from './suggestions.mjs';
import { loadOperatorConfig } from './operator.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
const schemas = ['catalog-pointer', 'catalog', 'config', 'descriptions', 'directory', 'metadata', 'snapshot'].map(name => `schemas/${name}.schema.json`);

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

export async function planDeploy(configPath = 'config.json', distPath = 'dist', { appPath, operatorConfig } = {}) {
  const absolute = resolve(configPath), instance = dirname(absolute), { config } = await loadOperatorConfig(absolute, operatorConfig);
  const base = appPath || config.site.basePath;
  if (!base || !/^\/(?!\/)(?:[^?#]*\/)?$/.test(base) || base.split('/').some(part => part === '.' || part === '..'))
    throw new Error('deploy requires a reviewed --app-path /vitrina/ or site.basePath');
  const storage = config.operator?.storage;
  if (!storage) throw new Error('operator.storage is required for deploy');
  const dist = resolve(distPath), distInfo = await lstat(dist);
  if (!distInfo.isDirectory() || distInfo.isSymbolicLink()) throw new Error('Unsafe dist root');
  const publicConfig = JSON.parse(await readFile(join(dist, 'config.json'), 'utf8'));
  if (publicConfig.operator) throw new Error('Operator settings in browser config');
  const pointer = JSON.parse(await readFile(join(dist, 'data/current.json'), 'utf8'));
  if (pointer.version !== 1) throw new Error('Invalid local catalog pointer');
  if (config.fullText?.transcripts && !pointer.fullTextUrl) throw new Error('Transcript search release is missing');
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
    try { if (db.prepare('SELECT value FROM meta WHERE key=?').get('catalog_hash')?.value !== hash) throw new Error('Full-text database does not match catalog'); }
    finally { db.close(); }
  }
  const appNames = ['app.js', 'fulltext-worker.js', 'sqlite3.wasm', 'sqlite3.LICENSE.md', 'style.css', 'config.json', ...schemas];
  if (typeof config.metadataSchema === 'string' && !/^[a-z][a-z0-9+.-]*:/i.test(config.metadataSchema)) appNames.push(safePath(config.metadataSchema));
  appNames.push('index.html');
  const app = [];
  for (const name of [...new Set(appNames)]) app.push(await asset(dist, name));
  const appHash = createHash('sha256');
  for (const item of app) appHash.update(item.name + '\0' + item.digest + '\n');
  const appId = appHash.digest('hex').slice(0, 24);
  const prefix = base.replace(/\/$/, '');
  const entries = [
    ...data.map(item => ({ ...item, remote: `${prefix}/data/${item.name}` })),
    ...app.map(item => ({ ...item, remote: `${prefix}/releases/${appId}/${item.name}` })),
  ];
  return { appId, dataId, catalogHash: hash, entries, storage: storage.type === 'local' ? { ...storage, root: resolve(instance, storage.root) } : storage, activated: false };
}

function run(command, args) {
  return new Promise((ok, no) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false, timeout: 120000 });
    let stderr = '';
    child.stdout.on('data', () => {});
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', no);
    child.on('close', code => code === 0 ? ok() : no(new Error(`${command} failed (${code}): ${stderr.slice(0, 300)}`)));
  });
}

export function deployTransport(storage) {
  if (storage.type === 'local') {
    const root = resolve(storage.root);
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
        let directory = root;
        for (const part of path.slice(1).split('/').slice(0, -1)) {
          directory = join(directory, part);
          try { const info = await lstat(directory); if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Unsafe storage directory'); }
          catch (error) { if (error.code === 'ENOENT') await mkdir(directory); else throw error; }
        }
        const temp = target + '.' + process.pid + '.uploading';
        await copyFile(source, temp, constants.COPYFILE_EXCL);
        try { await link(temp, target); } finally { await unlink(temp); }
      },
    };
  }
  const [host, base, extra] = storage.remote.split(':');
  if (extra || !/^[\w.-]+$/.test(host || '') || !/^[\w/.-]+$/.test(base || '') || base.startsWith('/') || base.split('/').some(part => part === '.' || part === '..')) throw new Error('Unsafe deploy remote');
  const remote = path => `${host}:${quote(base.replace(/\/$/, '') + path)}`;
  const ssh = `ssh -o BatchMode=yes -o ConnectTimeout=8 -p ${storage.sshPort}`;
  return {
    async read(path) {
      const work = await mkdtemp(join(tmpdir(), 'vitrina-deploy-read-'));
      try {
        const dest = join(work, 'asset');
        try { await run('rsync', ['-rt', '-e', ssh, '--', remote(path), dest]); }
        catch (error) { if (/failed \(23\):.*(?:link_stat|change_dir).*No such file or directory/s.test(error.message)) return null; throw error; }
        return await readFile(dest);
      } finally { await rm(work, { recursive: true, force: true }); }
    },
    async writeImmutable(path, source) {
      await run('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '-p', String(storage.sshPort), host, 'mkdir -p ' + quote(base.replace(/\/$/, '') + dirname(path))]);
      await run('rsync', ['-rlt', '--ignore-existing', '-e', ssh, '--', source, remote(path)]);
    },
  };
}

export async function deploy(configPath, distPath, options = {}) {
  const plan = await planDeploy(configPath, distPath, options), remote = options.remote || deployTransport(plan.storage);
  const changes = [];
  for (const item of plan.entries) {
    const before = await remote.read(item.remote);
    if (before && sha(before) !== item.digest) throw new Error('Immutable remote release conflict: ' + item.remote);
    changes.push({ ...item, present: Boolean(before) });
  }
  if (!options.apply) return { dryRun: true, appId: plan.appId, dataId: plan.dataId, paths: changes.filter(item => !item.present).map(item => item.remote), activated: false };
  const staged = [];
  for (const item of changes) {
    if (sha(await readFile(item.file)) !== item.digest) throw new Error('Local release asset changed: ' + item.name);
    const current = await remote.read(item.remote);
    if (current && sha(current) !== item.digest) throw new Error('Concurrent remote release conflict: ' + item.remote);
    if (!current) {
      await remote.writeImmutable(item.remote, item.file);
      const verified = await remote.read(item.remote);
      if (!verified || sha(verified) !== item.digest) throw new Error('Release verification failed: ' + item.remote);
      staged.push(item.remote);
    }
  }
  return { appId: plan.appId, dataId: plan.dataId, staged, activated: false };
}
