// Browser-only WebDAV submission ([VIT-51](../tickets/VIT-51.md)).
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { boundedText, validateBatch } from '../src/incoming.mjs';

export function selection(files) {
  const manifest = {
    version: 1,
    batchId: crypto.randomUUID(),
    files: files.map((file) => ({
      path: file.webkitRelativePath || file.name,
      bytes: file.size,
      sha256: '0'.repeat(64),
    })),
  };
  validateBatch(manifest, manifest.batchId);
  return { manifest, files, committing: false, owned: false };
}

export async function submit(queue, batch, signal, progress) {
  if (new URL(queue).origin !== location.origin) throw new Error('Uploads require same-origin storage');
  const { manifest, files } = batch;
  if (batch.owned && !batch.committing) {
    manifest.batchId = crypto.randomUUID();
    batch.owned = false;
  }
  const base = `${queue}${manifest.batchId}/`;
  const ready = base + 'ready.json';
  const options = {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(3600000)]),
  };
  async function send(method, url, allowed, headers = {}, body = undefined) {
    const r = await fetch(url, { ...options, method, headers, body });
    await r.body?.cancel();
    if (!allowed.includes(r.status)) {
      const help = {
        401: 'Sign in again',
        403: 'Write access denied',
        405: 'Check WebDAV permissions',
        412: 'Name conflict',
        507: 'Storage full',
      };
      throw new Error(`${method} ${r.status}: ${help[r.status] || 'Check storage and retry'}`);
    }
  }
  async function reconcile() {
    const r = await fetch(ready, { ...options, signal: AbortSignal.timeout(15000) });
    if (r.status === 404) {
      await r.body?.cancel();
      return false;
    }
    if ((await boundedText(r)) !== JSON.stringify(manifest))
      throw new Error('Ready marker conflict; contact operator');
    return true;
  }
  async function stage(url, body) {
    const temp = url + '.uploading.bin';
    await send('PUT', temp, [201], { 'If-None-Match': '*', 'Content-Type': 'application/octet-stream' }, body);
    if (url === ready) batch.committing = true;
    await send('MOVE', temp, [201], { Destination: url, Overwrite: 'F' });
  }
  if (batch.committing) {
    if (await reconcile()) return;
    throw new Error('Submission uncertain. Refresh pending files before starting again.');
  }
  await send('MKCOL', queue, [201, 405]);
  await send('MKCOL', base, [201]);
  batch.owned = true;
  const dirs = new Set();
  for (const [i, file] of files.entries()) {
    const entry = manifest.files[i];
    let url = base;
    const parts = ['files', ...entry.path.split('/').map(encodeURIComponent)];
    const name = parts.pop();
    for (const part of parts) {
      url += part + '/';
      if (!dirs.has(url)) await send('MKCOL', url, [201]);
      dirs.add(url);
    }
    const hash = sha256.create();
    for (let offset = 0; offset < file.size; offset += 2 ** 22) {
      signal.throwIfAborted();
      hash.update(new Uint8Array(await file.slice(offset, offset + 2 ** 22).arrayBuffer()));
    }
    entry.sha256 = bytesToHex(hash.digest());
    progress(`Uploading ${i + 1} of ${files.length}: ${entry.path}`);
    await stage(url + name + '.bin', file);
  }
  signal.throwIfAborted();
  progress('Confirming submission…');
  try {
    await stage(ready, JSON.stringify(manifest));
  } catch (error) {
    if (batch.committing && (await reconcile())) return;
    throw error;
  }
}
