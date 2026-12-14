// Bounded local and WebDAV queue access ([VIT-52](../tickets/VIT-52.md)).
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, readdir, rename, rm, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { fileURL, key } from './core.mjs';
import { storageFetch } from './webdav.mjs';
import { deployTransport } from './deploy.mjs';
import { batchId, boundedText, children, maxManifest, validPath } from './incoming.mjs';
import { excluded } from './sources.mjs';

export async function queueStore(config, root) {
  const storage = { ...config.operator?.storage };
  if (!['local', 'webdav'].includes(storage.type)) throw new Error('Incoming requires local or WebDAV storage');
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
  async function manifest(path) {
    if (fetcher) return JSON.parse(await boundedText(await get(fileURL(path, storage.url))));
    const file = await local(path, false);
    if ((await lstat(file)).size > maxManifest) throw new Error('Oversized manifest');
    return JSON.parse(await boundedText(new Response(createReadStream(file))));
  }
  async function stream(path) {
    if (!fetcher) return createReadStream(await local(key(path), false));
    const response = await get(fileURL(path, storage.url), 600000);
    if (response.status !== 200) {
      await response.body?.cancel();
      throw new Error('Missing media');
    }
    return response.body;
  }
  async function snapshot(path, file, target) {
    const hash = createHash('sha256');
    let bytes = 0;
    async function* checked() {
      for await (const chunk of await stream(path)) {
        if ((bytes += chunk.length) > file.bytes) throw new Error('Oversized payload');
        hash.update(chunk);
        yield chunk;
      }
      if (bytes !== file.bytes || hash.digest('hex') !== file.sha256) throw new Error('Payload changed');
    }
    if (!target) {
      for await (const _ of checked()) {
        /* verify only */
      }
      return;
    }
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    const temp = target + '.' + randomUUID();
    try {
      await pipeline(checked(), createWriteStream(temp, { flags: 'wx', mode: 0o600 }));
      await rename(temp, target);
    } finally {
      await rm(temp, { force: true });
    }
  }
  async function discover() {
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
              unmanaged.push(path);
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
    return { jobs, unmanaged, partial };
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
  return { remote, list, manifest, snapshot, discover, verifyTree };
}
