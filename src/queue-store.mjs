// Bounded local, rsync and WebDAV queue access ([VIT-52](../tickets/VIT-52.md)).
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, readdir, rename, rm, rmdir, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { fileURL, key } from './core.mjs';
import { storageFetch } from './webdav.mjs';
import { deployTransport } from './deploy.mjs';
import { batchId, boundedText, children, formats, maxManifest, validPath } from './incoming.mjs';
import { rsyncConnection, listConnection } from './indexer.mjs';
import { excluded } from './sources.mjs';

// A literal file list keeps contributor filenames out of the remote shell.
async function* download(connection, paths, limit) {
  const dir = await mkdtemp(join(tmpdir(), 'vitrina-incoming-'));
  try {
    const list = join(dir, 'paths'), dest = join(dir, 'data');
    await mkdir(dest);
    await writeFile(list, paths.map(path => key(path).slice(1)).join('\n') + '\n');
    await promisify(execFile)('rsync', [
      '-t', '--files-from=' + list, '--max-size=' + limit, '-e',
      connection.ssh, '--', connection.source, dest + '/',
    ], { timeout: 1800000 });
    for (const path of paths) {
      const file = join(dest, path);
      if (!(await lstat(file)).isFile()) throw new Error('Missing or unsafe rsync payload');
    }
    yield dest;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function queueStore(config, root, source) {
  const storage = { ...config.operator?.storage };
  if (!['local', 'webdav', 'rsync'].includes(storage.type)) throw new Error('Missing incoming storage');
  const rsync = storage.type === 'rsync' ? rsyncConnection(storage) : source;
  let directory;
  async function refresh() {
    if (!rsync) return;
    directory = new Map();
    for (const path of await listConnection(rsync, true)) {
      const split = path.lastIndexOf('/', path.length - 2) + 1;
      const parent = path.slice(0, split);
      if (!directory.has(parent)) directory.set(parent, []);
      directory.get(parent).push(path.slice(split));
    }
  }
  if (storage.type === 'local') storage.root = resolve(root, storage.root);
  const remote = await deployTransport(storage, root);
  const fetcher = storage.type === 'webdav' && (await storageFetch(storage, root));
  async function get(url, timeout = 30000) {
    return fetcher(url, { signal: AbortSignal.timeout(timeout), cache: 'no-store' });
  }
  async function local(path, directory) {
    let file = storage.root;
    for (const part of ['', ...path.split('/').filter(Boolean)]) {
      file = join(file, part);
      const info = await lstat(file);
      if (info.isSymbolicLink() || !(info.isDirectory() || (!directory && info.isFile())))
        throw new Error('Unsafe queue entry');
    }
    return file;
  }
  let budget = 5000;
  async function list(path) {
    if (--budget < 0) throw new Error('Queue scan limit exceeded');
    if (path !== '/') key(path.slice(0, -1));
    if (rsync) return (directory.get(path) || []).sort();
    if (fetcher) {
      const url = path === '/' ? storage.url : fileURL(path.slice(0, -1), storage.url) + '/';
      return children(await boundedText(await get(url), 10 * 2 ** 20), url);
    }
    const entries = await readdir(await local(path, true), { withFileTypes: true });
    if (entries.length > 10000) throw new Error('Listing limit exceeded');
    return entries
      .map((entry) => {
        if (!entry.isFile() && !entry.isDirectory()) throw new Error('Unsafe queue entry');
        return entry.name + (entry.isDirectory() ? '/' : '');
      })
      .sort();
  }
  async function markerText(path) {
    if (storage.type === 'rsync') {
      for await (const dir of download(rsync, [path], maxManifest))
        return await boundedText(new Response(createReadStream(join(dir, path))));
    }
    if (fetcher) return boundedText(await get(fileURL(path, storage.url)));
    const file = await local(path, false);
    if ((await lstat(file)).size > maxManifest) throw new Error('Oversized manifest');
    return boundedText(new Response(createReadStream(file)));
  }
  const manifest = async path => JSON.parse(await markerText(path));
  // WebDAV DELETE on a collection is recursive, even if a listing just
  // showed it empty. Use only a filesystem/SSH rmdir for directories.
  async function removeEmpty(path) {
    key(path);
    if (!path.includes('/incoming/') || path.endsWith('/incoming')) throw new Error('Unsafe queue cleanup');
    if (storage.type === 'local') await rmdir(await local(path, true));
    else if (rsync?.sshConfig) {
      const quoted = "'." + path.replaceAll("'", "'\\''") + "'";
      await promisify(execFile)('ssh', ['-F', rsync.sshConfig, 'vitrina-subvolume', 'rmdir ' + quoted],
        { timeout: 30000 });
    } else await remote.removeEmpty(path);
    if (directory) {
      directory.delete(path + '/');
      const parent = dirname(path) + '/';
      directory.set(parent, (directory.get(parent) ?? []).filter(name => name !== basename(path) + '/'));
    }
  }
  async function prune(paths) {
    const folders = new Set();
    for (const path of paths) {
      for (let folder = dirname(path); folder.includes('/incoming/'); folder = dirname(folder))
        folders.add(folder);
    }
    for (const folder of [...folders].sort((a, b) => b.length - a.length)) {
      try {
        if (directory && !directory.get(dirname(folder) + '/')?.includes(basename(folder) + '/')) continue;
        if (!(await list(folder + '/')).length) await removeEmpty(folder);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
  }
  async function* stream(path, limit, headers) {
    if (storage.type === 'rsync') {
      for await (const dir of download(rsync, [path], limit)) yield* createReadStream(join(dir, path));
      return;
    }
    if (!fetcher) return yield* createReadStream(await local(key(path), false));
    const response = await get(fileURL(path, storage.url), 600000);
    if (response.status !== 200) {
      await response.body?.cancel();
      throw new Error('Missing media');
    }
    headers.etag = response.headers.get('etag');
    yield* response.body;
  }
  async function snapshot(path, file, target, staged) {
    const hash = createHash('sha256');
    const headers = {};
    let bytes = 0;
    async function* checked() {
      const source = staged ? createReadStream(join(staged, path)) : stream(path, file?.bytes ?? 8 * 2 ** 30, headers);
      for await (const chunk of source) {
        if ((bytes += chunk.length) > (file?.bytes ?? 8 * 2 ** 30)) throw new Error('Oversized payload');
        hash.update(chunk);
        yield chunk;
      }
      if (file && (bytes !== file.bytes || hash.digest('hex') !== file.sha256)) throw new Error('Payload changed');
    }
    if (!target) {
      for await (const _ of checked()) {
        /* verify only */
      }
      return headers.etag;
    }
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    const temp = target + '.' + randomUUID();
    try {
      await pipeline(checked(), createWriteStream(temp, { flags: 'wx', mode: 0o600 }));
      await rename(temp, target);
      if (!file) return { bytes, sha256: hash.digest('hex') };
    } finally {
      await rm(temp, { force: true });
    }
  }
  async function discover(automatic = false) {
    await refresh();
    const loose = [];
    async function collect(parent, path, relative) {
      if (!validPath(relative.replace(/\/$/, ''))) unmanaged.push(path);
      else if (relative.endsWith('/')) {
        for (const name of await list(path)) await collect(parent, path + name, relative + name);
      } else if (formats.test(relative)) {
        loose.push({ source: path, path: parent.slice(1) + relative });
        if (loose.length > 1000) throw new Error('Loose upload limit exceeded');
      } else unmanaged.push(path);
    }
    const jobs = [],
      unmanaged = [],
      partial = [];
    async function visit(parent) {
      for (const name of await list(parent)) {
        if (name === 'incoming/') {
          for (const entry of await list(parent + name)) {
            const id = entry.slice(0, -1),
              path = parent + name + entry;
            if (!entry.endsWith('/') || !batchId.test(id)) {
              if (automatic) await collect(parent, path, entry);
              else unmanaged.push(path);
              continue;
            }
            const contents = await list(path);
            if (!contents.includes('ready.json')) {
              partial.push(path);
              continue;
            }
            if (contents.some((n) => !['ready.json', 'files/', 'status.json'].includes(n))) {
              unmanaged.push(path);
              continue;
            }
            jobs.push({ parent, path, id });
            if (jobs.length > 500) throw new Error('Batch limit exceeded');
          }
        } else if (name === 'incoming') unmanaged.push(parent + name);
        else if (name.endsWith('/') && !excluded(parent + name, config)) {
          if (!validPath((parent + name).slice(1, -1))) {
            unmanaged.push(parent + name);
            continue;
          }
          await visit(parent + name);
        }
      }
    }
    await visit('/');
    return { jobs, unmanaged, partial, ...(automatic ? { loose } : {}) };
  }
  async function verifyTree(path, files) {
    const expected = new Set();
    for (const file of files) {
      expected.add(file.path + '.bin');
      for (let i = 0; i < file.path.length; i++) if (file.path[i] === '/') expected.add(file.path.slice(0, i + 1));
    }
    async function check(prefix) {
      for (const name of await list(path + 'files/' + prefix)) {
        if (!expected.delete(prefix + name)) throw new Error('Unexpected payload');
        if (name.endsWith('/')) await check(prefix + name);
      }
    }
    await check('');
    if (expected.size) throw new Error('Incomplete payload');
  }
  async function* stage(paths) {
    if (rsync) yield* download(rsync, paths, 8 * 2 ** 30);
    else yield undefined;
  }
  const canPrune = storage.type === 'local' || Boolean(rsync);
  return { remote, list, manifest, markerText, snapshot, discover, verifyTree, stage, refresh,
    prune: canPrune && prune, removeEmpty: canPrune && removeEmpty };
}
