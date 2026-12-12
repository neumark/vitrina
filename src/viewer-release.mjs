// Prepares a checksum-pinned GitHub viewer archive ([VIT-42](../tickets/VIT-42.md)).
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, basename } from 'node:path';
import yauzl from 'yauzl';
import { checkConfig } from './core.mjs';
import { writeBrowserConfig } from './build.mjs';
import { viewerArchiveFiles } from './viewer-assets.mjs';

const limit = 32 * 1024 * 1024;
const allowed = new Set(['viewer-manifest.json', ...viewerArchiveFiles]);
const releaseTag = /^v\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?$/;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const github = 'https://github.com';
const downloadHosts = new Set(['https://release-assets.githubusercontent.com', 'https://objects.githubusercontent.com']);

export function checkViewerPin(pin) {
  if (!pin || Object.keys(pin).length !== 2 || !releaseTag.test(pin.tag || '') || !/^[a-f0-9]{64}$/.test(pin.sha256 || ''))
    throw new Error('viewer-release.json requires an exact viewer release tag and lowercase SHA-256');
  return pin;
}

async function downloadArchive(tag, fetcher) {
  const signal = AbortSignal.timeout(60_000);
  let url = new URL(`/neumark/vitrina/releases/download/${tag}/vitrina-viewer.zip`, github);
  for (let redirects = 0; redirects < 3; redirects++) {
    const response = await fetcher(url, { signal, redirect: 'manual', credentials: 'omit' });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const location = response.headers.get('location');
      if (!location) throw new Error('Viewer download redirect has no destination');
      url = new URL(location, url);
      if (url.username || url.password || !downloadHosts.has(url.origin))
        throw new Error('Viewer download redirected outside GitHub release assets');
      continue;
    }
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
      await response.body?.cancel();
      throw new Error(`Viewer archive unavailable or too large (HTTP ${response.status})`);
    }
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.length;
      if (length > limit) throw new Error('Viewer download exceeded its byte limit');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks, length);
  }
  throw new Error('Too many viewer download redirects');
}

async function extractViewer(bytes, tag) {
  const zip = await yauzl.fromBufferPromise(bytes, { lazyEntries: true, strictFileNames: true });
  const entries = new Map();
  let total = 0;
  try {
    if (zip.entryCount !== allowed.size) throw new Error('Unexpected viewer archive entry count');
    for await (const entry of zip.eachEntry()) {
      const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
      if (!allowed.has(entry.fileName) || entries.has(entry.fileName) || (mode !== 0 && mode !== 0o100000) || (entry.externalFileAttributes & 0x10))
        throw new Error('Viewer archive contains an unexpected, duplicate or non-regular entry');
      total += entry.uncompressedSize;
      if (total > limit || (entry.fileName === 'viewer-manifest.json' && entry.uncompressedSize > 8192))
        throw new Error('Viewer archive expanded size exceeded its limit');
      const stream = await zip.openReadStreamPromise(entry);
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      entries.set(entry.fileName, Buffer.concat(chunks));
    }
  } finally { zip.close(); }
  const manifest = JSON.parse(entries.get('viewer-manifest.json').toString('utf8'));
  if (manifest.tag !== tag || manifest.format !== 1 || manifest.configVersion !== 1 || manifest.catalogVersion !== 1)
    throw new Error('Viewer manifest version is incompatible with this CLI');
  for (const name of viewerArchiveFiles) {
    if (manifest.assets?.[name] !== sha256(entries.get(name))) throw new Error('Viewer asset digest mismatch: ' + name);
  }
  entries.delete('viewer-manifest.json');
  return entries;
}

export async function prepareViewer({ configPath = 'config.json', out = 'dist', fetcher = fetch } = {}) {
  const absolute = resolve(configPath), instance = dirname(absolute), output = resolve(out);
  const pin = checkViewerPin(JSON.parse(await readFile(join(instance, 'viewer-release.json'), 'utf8')));
  const config = checkConfig(JSON.parse(await readFile(absolute, 'utf8')));
  const archive = await downloadArchive(pin.tag, fetcher);
  if (sha256(archive) !== pin.sha256) throw new Error('Viewer archive SHA-256 differs from the instance pin');
  const entries = await extractViewer(archive, pin.tag);
  await mkdir(output);
  try {
    for (const [name, bytes] of entries) {
      const file = join(output, name);
      if (basename(name) !== name) await mkdir(dirname(file), { recursive: true });
      await writeFile(file, bytes, { flag: 'wx' });
    }
    await writeBrowserConfig(config, absolute, output, [...viewerArchiveFiles, 'config.json']);
    const assets = Object.fromEntries([...entries].map(([name, bytes]) => [name, sha256(bytes)]));
    await writeFile(join(output, '.viewer-release.json'), JSON.stringify({ ...pin, assets }) + '\n', { flag: 'wx' });
  } catch (error) {
    await rm(output, { recursive: true, force: true });
    throw error;
  }
  return { out: output, ...pin };
}
