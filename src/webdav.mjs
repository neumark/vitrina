import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURL } from './core.mjs';
import { authenticatedFetch, readCredentials } from './node-tools.mjs';

export async function storageFetch(storage, instance) {
  const credentials = await readCredentials(join(instance, '.env'));
  if (!credentials.username || new URL(storage.url).origin !== `https://${credentials.username}.your-storagebox.de`)
    throw new Error('WebDAV requires matching Storage Box account credentials in the instance .env');
  return authenticatedFetch(storage.url, credentials, (url, options) =>
    fetch(url, { ...options, redirect: 'error' }));
}

export async function webdavTransport(storage, instance) {
  const request = await storageFetch(storage, instance);
  const url = path => fileURL(path, storage.url);
  const directories = new Set();
  async function send(method, path, statuses, options = {}) {
    // Apache redirects existing collections without a trailing slash.
    const target = method === 'MKCOL' ? url(path) + '/' : url(path);
    const response = await request(target, {
      method, signal: AbortSignal.timeout(method === 'PUT' || method === 'GET' ? 600_000 : 30_000), ...options,
    }).catch(error => {
      throw new Error(`WebDAV ${method} ${path}: ${error.cause?.code || error.name}`);
    });
    const accepted = statuses.includes(response.status);
    if (!accepted || method !== 'GET' || response.status === 404) await response.body?.cancel();
    if (!accepted) throw new Error(`WebDAV ${method} ${path}: HTTP ${response.status}`);
    return response;
  }
  async function publish(path, source, overwrite, expectedHash) {
    const parts = path.split('/');
    for (let i = 2; i < parts.length; i++) {
      const directory = parts.slice(0, i).join('/');
      if (directories.has(directory)) continue;
      await send('MKCOL', directory, [201, 405]);
      directories.add(directory);
    }
    const temp = path + '.' + randomUUID() + '.uploading';
    const file = typeof source === 'string';
    const size = file ? (await stat(source)).size : source.length;
    await send('PUT', temp, [201], {
      headers: { 'If-None-Match': '*', 'Content-Length': String(size) },
      body: file ? createReadStream(source) : source, duplex: 'half',
    });
    try {
      if (expectedHash && await digest(temp) !== expectedHash) throw new Error('Transferred media differs');
      await send('MOVE', temp, overwrite ? [201, 204] : [201], {
        headers: { Destination: url(path), Overwrite: overwrite ? 'T' : 'F' },
      });
    } catch (error) {
      await send('DELETE', temp, [204, 404]).catch(() => {});
      throw error;
    }
  }
  async function digest(path) {
    const response = await send('GET', path, [200, 404]);
    if (response.status === 404) return null;
    const hash = createHash('sha256');
    for await (const chunk of response.body) hash.update(chunk);
    return hash.digest('hex');
  }
  return {
    async read(path) {
      const response = await send('GET', path, [200, 404]);
      return response.status === 404 ? null : Buffer.from(await response.arrayBuffer());
    },
    async upload(path, file, hash) {
      const existing = await digest(path);
      if (existing === null) await publish(path, file, false, hash);
      else if (existing !== hash) throw new Error('Existing media differs');
    },
    writeImmutable: (path, source) => publish(path, source, false),
    writeMutable: (path, bytes) => publish(path, bytes, true),
    removeOwned: (path, etag) => send('DELETE', path, [204, 404], {
      headers: etag?.startsWith('"') ? { 'If-Match': etag } : {},
    }),
  };
}
