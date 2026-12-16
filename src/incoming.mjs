// Shared, untrusted batch and directory data ([VIT-49](../tickets/VIT-49.md)).
import { parseHTML } from './dom.mjs';
import { urlKey } from './core.mjs';

export const batchId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const digestPattern = /^[a-f0-9]{64}$/;
export const formats =
  /\.(?:mp4|mov|webm|m4v|mp3|wav|m4a|ogg|flac|jpg|jpeg|png|gif|webp|avif|heic|heif|pdf|epub|ged)$/i;
export const fold = (name) => name.normalize('NFC').toLowerCase();
export const maxManifest = 2 ** 20;

export function validPath(path) {
  if (typeof path !== 'string' || path.length > 768 || /[\\\0-\x1f\x7f]/.test(path)) return false;
  const parts = path.split('/');
  return (
    parts.length <= 16 &&
    parts.every(
      (p) =>
        p &&
        !p.startsWith('.') &&
        !/[. ]$/.test(p) &&
        !/^(?:incoming|vitrina|index\.md)$/i.test(p) &&
        !/\.(?:md|uploading)$/i.test(p) &&
        new TextEncoder().encode(p).length <= 196,
    )
  );
}

export function validateBatch(data, id) {
  if (
    !batchId.test(id) ||
    data?.version !== 1 ||
    data.batchId !== id ||
    new TextEncoder().encode(JSON.stringify(data)).length > maxManifest
  )
    throw new Error('Invalid or oversized batch');
  return validateFiles(data.files);
}

export function validateFiles(files) {
  if (!Array.isArray(files) || !files.length || files.length > 1000)
    throw new Error('Invalid or oversized batch');
  const paths = new Map();
  let total = 0;
  for (const file of files) {
    if (
      !validPath(file?.path) ||
      !formats.test(file.path) ||
      !Number.isSafeInteger(file.bytes) ||
      file.bytes <= 0 ||
      file.bytes > 8 * 2 ** 30 ||
      (total += file.bytes) > 32 * 2 ** 30 ||
      typeof file.sha256 !== 'string' ||
      !digestPattern.test(file.sha256)
    )
      throw new Error(`Unsupported path, size or digest: ${file?.path}`);
    const parts = file.path.split('/');
    for (let i = 1; i <= parts.length; i++) {
      const prefix = parts.slice(0, i).join('/');
      const key = fold(prefix);
      if (paths.has(key) && (i === parts.length || paths.get(key) !== prefix))
        throw new Error(`Conflicting paths: ${prefix}`);
      paths.set(key, i === parts.length ? null : prefix);
    }
  }
  return files;
}

export function batchStatus(data, id) {
  if (
    data?.version !== 1 ||
    data.batchId !== id ||
    !['processing', 'awaiting review', 'failed', 'published'].includes(data.state) ||
    (data.state === 'published' && !/^[a-z0-9-]{1,64}$/.test(data.releaseId))
  )
    throw new Error('Invalid batch status');
  return data.state;
}

export async function boundedText(response, max = maxManifest) {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > max) {
    await response.body?.cancel();
    throw new Error(`Unavailable or oversized response (${response.status})`);
  }
  let size = 0,
    text = '';
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for await (const chunk of response.body) {
    if ((size += chunk.length) > max) throw new Error('Response limit exceeded');
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

// Return decoded immediate child names only; never follow links supplied by HTML.
export function children(html, url) {
  if (/<html[\s>]/i.test(html) && !/<\/html\s*>/i.test(html)) throw new Error('Incomplete directory index');
  const doc = parseHTML(html);
  if (
    !/^Index of\s/i.test((doc.querySelector('title') || doc.querySelector('h1'))?.textContent.trim() || '') ||
    doc.querySelector('form input[type=password]')
  )
    throw new Error('Not a directory index');
  const names = new Set();
  for (const anchor of doc.querySelectorAll('a[href]')) {
    const href = anchor.getAttribute('href');
    if (!href || /[?#]/.test(href)) continue;
    let path;
    try {
      path = urlKey(href, url, url).slice(1);
    } catch {
      continue;
    }
    if (!path || path.includes('/')) continue;
    names.add(path + (href.endsWith('/') ? '/' : ''));
    if (names.size > 10000) throw new Error('Listing limit exceeded');
  }
  return [...names].sort();
}
