// Plans local-first uploads; publication is explicit ([VIT-23](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-23.md), [VIT-15](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-15.md)).
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { checkGenericSshHost } from './ssh-host.mjs';
import { createReadStream } from 'node:fs';
import { readFile, lstat, mkdir, writeFile, copyFile, link, unlink } from 'node:fs/promises';
import { basename, dirname, join, resolve, relative, sep } from 'node:path';
import { constants } from 'node:fs';
import { stringify as yaml } from 'yaml';
import { marked } from 'marked';
import { key } from './core.mjs';
import { eligible, frontmatter, parseHTML } from './sources.mjs';
import { loadOperatorConfig } from './operator.mjs';
import { webdavTransport } from './webdav.mjs';
import { withStorageBox } from './storagebox.mjs';

async function fileHash(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}
const encode = value => encodeURIComponent(value);
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";

export function destination(file, directory, config) {
  if (!directory?.startsWith('/') || /[\\\x00-\x1f]/.test(directory)) throw new Error('Destination must be an absolute library directory');
  const path = key(directory.replace(/\/$/, '') + '/' + basename(file));
  if (path.split('/').slice(1).some(part => part.startsWith('.')) || !eligible(path, config)) throw new Error('Excluded or unsupported destination');
  const policy = config.operator?.organization;
  if (policy) {
    const folders = path.split('/').slice(1, -1);
    if (!policy.roots.includes(folders[0]) || folders.length > (policy.maxDepth || 3))
      throw new Error('Destination violates instance organization policy');
  }
  return path;
}

export function concept(existing, path, metadata, transcriptText) {
  if (existing !== null && !existing.startsWith('---\n')) throw new Error('Existing sidecar needs manual frontmatter reconciliation');
  const { data, body } = existing === null ? { data: {}, body: '' } : frontmatter(existing);
  if (data.resource && decodeURIComponent(data.resource) !== basename(path)) throw new Error('Concept resource conflict');
  data.type ||= /\.(mp4|mov|webm|m4v|mkv|avi)$/i.test(path) ? 'Video' : 'Document';
  data.title ||= metadata.title;
  data.resource = encode(basename(path));
  if (data.tags !== undefined && (!Array.isArray(data.tags) || data.tags.some(tag => typeof tag !== 'string'))) throw new Error('Existing tags are invalid');
  data.tags = [...new Set([...(data.tags || []), ...(metadata.tags || [])])];
  if (!data.description && metadata.summary) data.description = metadata.summary;
  let content = body;
  if (transcriptText) {
    if (/^#{1,6}\s+Transcript\b/im.test(content)) {
      if (!content.includes(transcriptText)) throw new Error('Existing transcript differs; merge manually');
    } else content = content.replace(/\s*$/, '\n\n') + '## Transcript\n\n' + transcriptText.trim() + '\n';
  }
  return '---\n' + yaml(data) + '---\n' + content;
}

export function indexEntry(existing, indexPath, target, label, siteName) {
  const base = 'https://library.invalid' + indexPath.split('/').map(encode).join('/');
  const wanted = new URL(target, base).href;
  const text = existing ?? (indexPath === '/index.md'
    ? '---\n' + yaml({ okf_version: '0.3', title: siteName }) + '---\n\n# Library\n'
    : '# ' + basename(dirname(indexPath)) + '\n');
  const doc = parseHTML(marked.parse(frontmatter(text).body));
  if ([...doc.querySelectorAll('a[href]')].some(a => new URL(a.getAttribute('href'), base).href === wanted)) return text;
  return text.replace(/\s*$/, '\n\n') + `- [${label.replace(/[\\[\]]/g, '\\$&').replace(/[\r\n]/g, ' ')}](${target})\n`;
}

async function localNote(root, path) {
  const target = join(root, path.slice(1));
  try { const s = await lstat(root); if (!s.isDirectory() || s.isSymbolicLink()) throw new Error('Unsafe library root'); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  let current = root;
  for (const part of relative(root, dirname(target)).split(sep).filter(Boolean)) {
    current = join(current, part);
    try { const s = await lstat(current); if (!s.isDirectory() || s.isSymbolicLink()) throw new Error('Unsafe library directory'); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
  try {
    const s = await lstat(target);
    if (!s.isFile() || s.isSymbolicLink()) throw new Error('Unsafe library note');
    return await readFile(target, 'utf8');
  } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

export async function planUpload({ configPath = 'config.json', operatorConfig, proposalPath, directory, file, transcript } = {}) {
  const absoluteConfig = resolve(configPath), root = dirname(absoluteConfig);
  const { config } = await loadOperatorConfig(absoluteConfig, operatorConfig);
  const proposal = proposalPath ? JSON.parse(await readFile(resolve(proposalPath), 'utf8')) : null;
  const source = resolve(file || proposal?.file || '');
  const info = await lstat(source);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error('Source must be a regular file');
  const metadata = proposal?.metadata;
  if (!metadata || !metadata.title || !Array.isArray(metadata.tags)) throw new Error('Upload requires a reviewed metadata proposal');
  const path = destination(source, directory, config);
  const notesRoot = join(root, 'library');
  let transcriptText;
  if (transcript || proposal?.transcript) {
    const sourceTranscript = resolve(transcript || proposal.transcript), s = await lstat(sourceTranscript);
    if (!s.isFile() || s.isSymbolicLink() || s.size > 4 * 1024 * 1024) throw new Error('Invalid transcript');
    transcriptText = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(sourceTranscript));
  }
  const edits = [];
  const sidecar = path + '.md';
  let before = await localNote(notesRoot, sidecar);
  edits.push({ path: sidecar, before, after: concept(before, path, metadata, transcriptText) });
  let dir = dirname(path), target = encode(basename(sidecar)), label = metadata.title;
  while (true) {
    const index = (dir === '/' ? '' : dir) + '/index.md';
    before = await localNote(notesRoot, index);
    edits.push({ path: index, before, after: indexEntry(before, index, target, label, config.site.name) });
    if (dir === '/') break;
    target = encode(basename(dir)) + '/'; label = basename(dir); dir = dirname(dir);
  }
  const storage = config.operator?.storage;
  return { source, path, metadata, bytes: info.size, mtimeMs: info.mtimeMs, edits, notesRoot, storage: storage?.type === 'local' ? { ...storage, root: resolve(root, storage.root) } : storage };
}

function run(command, args) {
  return new Promise((ok, no) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false });
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', no);
    child.on('close', code => code === 0 ? ok(stdout) : no(new Error(`${command} failed (${code}): ${stderr.slice(0, 500)}`)));
  });
}

async function transfer(plan) {
  const storage = plan.storage;
  if (!storage) throw new Error('operator.storage is required for --apply');
  if (storage.type === 'local') {
    const root = resolve(storage.root), target = join(root, plan.path.slice(1));
    const rootInfo = await lstat(root);
    if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new Error('Invalid local storage root');
    let dir = root;
    for (const part of plan.path.slice(1).split('/').slice(0, -1)) {
      dir = join(dir, part);
      try { const s = await lstat(dir); if (!s.isDirectory() || s.isSymbolicLink()) throw new Error('Unsafe storage directory'); }
      catch (e) { if (e.code === 'ENOENT') await mkdir(dir); else throw e; }
    }
    const hash = await fileHash(plan.source);
    try { await lstat(target); if (await fileHash(target) !== hash) throw new Error('Existing media differs'); return; }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
    const temporary = target + '.' + process.pid + '.uploading';
    await copyFile(plan.source, temporary, constants.COPYFILE_EXCL);
    try {
      if (await fileHash(temporary) !== hash) throw new Error('Transferred media differs');
      await link(temporary, target); // Atomic no-overwrite publication; fail if the transport cannot hard-link.
      if (await fileHash(target) !== hash) throw new Error('Published media differs');
    } finally { await unlink(temporary); }
  } else if (storage.type === 'storagebox') {
    const hash = await fileHash(plan.source);
    await withStorageBox(storage, dirname(plan.notesRoot), remote => remote.upload(plan.path, plan.source, hash));
  } else if (storage.type === 'webdav') {
    const remote = await webdavTransport(storage, dirname(plan.notesRoot));
    await remote.upload(plan.path, plan.source, await fileHash(plan.source));
  } else {
    const [host, remoteBase] = storage.remote.split(':');
    checkGenericSshHost(host);
    if (!host || !remoteBase || /[\s'"`$\\]/.test(host) || !remoteBase.startsWith('/') && !/^[\w-]/.test(remoteBase))
      throw new Error('Unsafe rsync remote');
    const remotePath = remoteBase.replace(/\/$/, '') + plan.path;
    await run('ssh', ['-p', String(storage.sshPort), host, 'mkdir -p ' + quote(dirname(remotePath))]);
    await run('rsync', ['-rlt', '--ignore-existing', '-e', `ssh -p ${storage.sshPort}`, '--', plan.source, host + ':' + quote(remotePath)]);
    const differences = await run('rsync', ['-rcn', '--itemize-changes', '-e', `ssh -p ${storage.sshPort}`, '--', plan.source, host + ':' + quote(remotePath)]);
    if (differences.trim()) throw new Error('Remote media differs; no metadata staged');
  }
}

export async function applyUpload(options) {
  const plan = await planUpload(options);
  const info = await lstat(plan.source);
  if (info.size !== plan.bytes || info.mtimeMs !== plan.mtimeMs) throw new Error('Source changed; prepare again');
  await transfer(plan);
  const changed = [];
  for (const edit of plan.edits) {
    if (edit.before === edit.after) continue;
    const current = await localNote(plan.notesRoot, edit.path);
    if (current !== edit.before) throw new Error('Local note changed: ' + edit.path + '; media may already be uploaded');
    const target = join(plan.notesRoot, edit.path.slice(1));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, edit.after, { flag: current === null ? 'wx' : 'w' });
    changed.push(edit.path);
  }
  return { media: plan.path, localNotes: changed, metadataPublished: false };
}
