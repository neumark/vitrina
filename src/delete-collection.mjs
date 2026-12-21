// A reviewed, file-by-file removal. Never send a recursive delete to storage.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rmdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { marked } from 'marked';
import { readCommittedOKF } from './committed-okf.mjs';
import { key } from './core.mjs';
import { deploy } from './deploy.mjs';
import { buildIndex } from './indexer.mjs';
import { digestPattern, validPath } from './incoming.mjs';
import { atomicJSON } from './node-tools.mjs';
import { loadOperatorConfig } from './operator.mjs';
import { planOKF } from './okf-publisher.mjs';
import { fileDigest } from './prepare-media.mjs';
import { makeCommit, privateDir } from './process-incoming.mjs';
import { queueStore } from './queue-store.mjs';
import { eligible, excluded, frontmatter, parseHTML } from './sources.mjs';
import { withStorageBox } from './storagebox.mjs';

const hash = data => createHash('sha256').update(data).digest('hex');
const fingerprint = data => hash(JSON.stringify(data));
const git = (root, ...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', timeout: 30000 }).trim();
const inside = (path, folder) => path === folder || path.startsWith(folder + '/');
const json = async file => JSON.parse(await readFile(file, 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return 'null';
}));

function collectionPath(directory, config) {
  const path = directory?.replace(/\/$/, '');
  if (!path?.startsWith('/') || !validPath(path.slice(1)) || excluded(path, config))
    throw new Error('Select one non-root collection by absolute library path');
  const base = config.site.basePath;
  if (!base) throw new Error('Collection removal requires site.basePath');
  const reserved = base === '/' ? ['/data', '/releases', '/schemas'] : [base.slice(0, -1)];
  if (reserved.some(p => inside(path, p) || inside(p, path))) throw new Error('Protected viewer directory');
  const policy = config.operator?.organization;
  const parts = path.slice(1).split('/');
  if (policy && (!policy.roots.includes(parts[0]) || parts.length > (policy.maxDepth ?? 3)))
    throw new Error('Collection outside organization policy');
  if (inside(config.site.caseCollection?.replace(/\/$/, '') ?? '', path))
    throw new Error('Select a different opening collection first');
  return key(path);
}

// Remove only a simple collection bullet. Never rewrite a handwritten paragraph.
function noteEdits(snapshot, folder) {
  const parent = join(dirname(folder), 'index.md');
  const edits = [];
  for (const path of snapshot.paths) {
    if (inside(path, folder)) {
      edits.push([path, null]);
      continue;
    }
    const text = snapshot.read(path).toString('utf8');
    const base = 'https://library.invalid' + path.split('/').map(encodeURIComponent).join('/');
    function refers(value) {
      const url = new URL(value, base);
      return url.origin === 'https://library.invalid' && inside(decodeURIComponent(url.pathname), folder);
    }
    const bodyStart = text.length - frontmatter(text).body.length;
    const updated = path !== parent ? text : text.slice(0, bodyStart) + text.slice(bodyStart).replace(
      /^[ \t]*[-+*] \[(?:\\.|[^\]\\\r\n])*\]\(([^()\r\n]+)\)[ \t]*(?:\r?\n|$)/gm,
      (line, href) => {
        const url = new URL(href, base);
        return refers(href) && [folder, folder + '/', folder + '/index.md'].includes(decodeURIComponent(url.pathname)) ? '' : line;
      });
    const { data, body } = frontmatter(updated);
    const doc = parseHTML(marked.parse(body));
    const links = [...doc.querySelectorAll('a[href],img[src]')].map(e => e.getAttribute('href') ?? e.getAttribute('src'));
    for (const record of [data, ...(data['x-vitrina']?.editions ?? [])])
      if (typeof record.resource === 'string') links.push(record.resource);
    if (links.some(refers)) throw new Error('Resolve references to the collection in library' + path);
    if (updated !== text) edits.push([path, updated]);
  }
  return edits;
}

async function inventory(store, folder, config, notes) {
  await store.refresh();
  let parent = '/';
  for (const part of folder.slice(1).split('/')) {
    if (!(await store.list(parent)).includes(part + '/')) throw new Error('Collection not found: ' + folder);
    parent += part + '/';
  }
  const files = [], directories = [];
  async function visit(path) {
    if (directories.length > 5000 || path.split('/').length > 64) throw new Error('Collection too deep or large');
    directories.push(path);
    for (const entry of await store.list(path + '/')) {
      const child = key(path + '/' + entry.replace(/\/$/, ''));
      if (entry === 'incoming/') {
        if ((await store.list(child + '/')).length) throw new Error('Collection has pending uploads: ' + child);
        directories.push(child);
      } else if (excluded(child, config) || entry.endsWith('.uploading')) {
        throw new Error('Unmanaged collection entry: ' + child);
      } else if (entry.endsWith('/')) await visit(child);
      else if (notes.has(child) || eligible(child, config)) files.push(child);
      else throw new Error('Unmanaged collection file: ' + child);
      if (files.length > 10000) throw new Error('Collection file limit exceeded');
    }
  }
  await visit(folder);
  return { files, directories: directories.reverse() };
}

export async function deleteCollection({ directory, configPath = 'config.json', operatorConfig, apply = false, review }) {
  if (apply && !digestPattern.test(review)) throw new Error('Preview deletion first and supply --apply --review DIGEST');
  const { config, root } = await loadOperatorConfig(configPath, operatorConfig);
  const folder = collectionPath(directory, config);
  const storage = config.operator?.storage;
  if (!['local', 'storagebox'].includes(storage?.type)) throw new Error('Deletion requires storagebox or local storage');
  const work = join(root, '.vitrina'), lock = join(work, 'incoming/lock');
  const run = async box => {
    const store = await queueStore(config, root, undefined, box);
    const { remote } = store;
    const snapshot = readCommittedOKF(root);
    if (snapshot.dirty || git(root, 'diff', '--cached', '--name-only')) throw new Error('Clean library and Git index required');
    const notes = new Set(snapshot.paths);
    const edits = noteEdits(snapshot, folder);
    const baselineFile = join(work, 'okf-baseline.json');
    const baseline = await json(baselineFile) ?? {};
    const tree = await inventory(store, folder, config, notes);
    const files = [];
    const seen = new Set();
    if (tree.files.length) for await (const stage of store.stage(tree.files)) {
      for (const path of tree.files) {
        const folded = path.normalize('NFC').toLowerCase();
        if (seen.has(folded)) throw new Error('Ambiguous archive path: ' + path);
        seen.add(folded);
        const info = await store.snapshot(path, null, null, stage);
        if (notes.has(path) && (baseline[path] !== info.sha256 || hash(snapshot.read(path)) !== info.sha256))
          throw new Error('Unverified or changed remote OKF: ' + path);
        files.push({ path, ...info });
      }
    }
    if (!files.length && !edits.some(([, body]) => body === null)) throw new Error('No collection files found');
    for (const path of Object.keys(baseline))
      if (inside(path, folder) && !tree.files.includes(path)) throw new Error('Remote OKF drift: ' + path);
    const entry = await remote.read(config.site.basePath + 'index.html');
    const previous = entry && hash(entry);
    const plan = {
      collection: folder, files, directories: tree.directories,
      removeNotes: edits.filter(([, body]) => body === null).map(([path]) => path),
      updateNotes: edits.filter(([, body]) => body !== null).map(([path]) => path),
    };
    const digest = fingerprint([root, config, snapshot.okfCommit, previous, baseline, plan, edits]);
    if (!apply) return { dryRun: true, ...plan, review: digest };
    if (review !== digest) throw new Error('Collection changed; preview deletion again');
    const dist = join(root, 'dist');
    const viewer = await json(join(dist, 'config.json'));
    if (viewer?.site?.basePath !== config.site.basePath) throw new Error('Prepare the matching viewer before deleting');
    // Catch remote drift outside the subtree before removing any files.
    const publication = await planOKF(root, remote, undefined, snapshot);
    if (publication.changes.some(change => change.changed && !inside(change.path, folder) &&
      !plan.updateNotes.includes(change.path)))
      throw new Error('Publish outstanding OKF changes before deleting a collection');
    const archive = join(work, 'deleted', review);
    await privateDir(join(work, 'deleted'));
    await privateDir(archive);
    if (files.length) for await (const stage of store.stage(tree.files))
      for (const file of files) await store.snapshot(file.path, file, join(archive, 'files', file.path), stage);
    for (const file of files)
      if (await fileDigest(join(archive, 'files', file.path)) !== file.sha256) throw new Error('Archive verification failed');
    await atomicJSON(join(archive, 'receipt.json'), { ...plan, review, previous, commit: snapshot.okfCommit });
    const commit = edits.length ? makeCommit(root, archive, snapshot.okfCommit, edits, 'Remove collection ' + folder) : null;
    const current = await remote.read(config.site.basePath + 'index.html');
    if ((current && hash(current)) !== previous || fingerprint(await inventory(store, folder, config, notes)) !== fingerprint(tree) ||
        git(root, 'rev-parse', 'HEAD') !== snapshot.okfCommit || readCommittedOKF(root).dirty ||
        git(root, 'diff', '--cached', '--name-only') ||
        fingerprint((await loadOperatorConfig(configPath, operatorConfig)).config) !== fingerprint(config))
      throw new Error('Collection changed while archiving');
    const removed = [];
    try {
      for (const file of files) {
        const token = box ? file.sha256 : await store.snapshot(file.path, file);
        await remote.removeOwned(file.path, token);
        removed.push(file);
        delete baseline[file.path];
      }
      for (const path of tree.directories) await remote.removeEmpty(path);
      if (commit) git(root, 'merge', '--ff-only', commit);
    } catch (error) {
      // Re-create only files we removed, never overwrite a concurrent upload.
      for (const file of removed) {
        const source = join(archive, 'files', file.path);
        try {
          if (await fileDigest(source) !== file.sha256) throw new Error('Archive changed');
          await remote.writeImmutable(file.path, source);
        } catch { throw new Error(`Partial removal; reconcile the verified archive at ${archive}`); }
      }
      throw error;
    }
    await atomicJSON(baselineFile, baseline);
    await buildIndex(configPath, join(dist, 'data'), { operatorConfig });
    const release = await deploy(configPath, dist, { operatorConfig, apply: true, activate: true, expectedEntryHash: previous });
    return { collection: folder, removed: files.length, archive, commit, appId: release.appId, activated: release.activated };
  };
  const execute = () => storage.type === 'storagebox' ? withStorageBox(storage, root, run) : run();
  if (!apply) return execute();
  await privateDir(work);
  await privateDir(dirname(lock));
  await mkdir(lock, { mode: 0o700 });
  try { return await execute(); }
  finally { await rmdir(lock); }
}
