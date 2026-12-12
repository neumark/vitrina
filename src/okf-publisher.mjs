// Drift-checked tracked OKF publication before release activation ([VIT-11](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-11.md), [VIT-25](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-25.md), [VIT-41](../tickets/VIT-41.md)).
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, lstat, realpath, mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { key } from './core.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const order = (a, b) => b.split('/').length - a.split('/').length || Number(a.endsWith('/index.md')) - Number(b.endsWith('/index.md')) || a.localeCompare(b);

async function baseline(root) {
  try { return JSON.parse(await readFile(join(root, '.vitrina/okf-baseline.json'), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
}

export async function planOKF(root, remote, names, snapshot) {
  root = resolve(root);
  const library = join(root, 'library');
  let realLibrary;
  if (!snapshot) {
    const info = await lstat(library);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Unsafe library root');
    realLibrary = await realpath(library);
  } else if (names) throw new Error('Cannot override paths from the indexed OKF commit');
  const tracked = snapshot ? snapshot.paths.map(path => 'library' + path)
    : names || execFileSync('git', ['ls-files', '-z', '--', 'library'], { cwd: root }).toString().split('\0').filter(Boolean);
  const expected = await baseline(root), changes = [];
  for (const name of tracked) {
    if (!name.startsWith('library/')) throw new Error('Tracked path outside library');
    const relative = name.slice('library/'.length), path = key('/' + relative);
    if (!relative.endsWith('.md') || relative.split('/').some(part => part.startsWith('.'))) throw new Error('Not tracked OKF Markdown: ' + name);
    const local = snapshot ? null : join(library, relative);
    if (local) {
      const file = await lstat(local);
      if (!file.isFile() || file.isSymbolicLink() || !(await realpath(local)).startsWith(realLibrary + sep)) throw new Error('Unsafe tracked OKF path: ' + path);
    }
    const bytes = snapshot ? snapshot.read(path) : await readFile(local);
    const current = await remote.read(path);
    if (expected[path] !== undefined && (current === null || sha(current) !== expected[path])) throw new Error('Remote OKF drift: ' + path);
    if (expected[path] === undefined && current !== null) throw new Error('Remote OKF lacks reviewed baseline: ' + path);
    changes.push({ path, local, bytes, digest: sha(bytes), before: current, changed: current === null || !Buffer.from(current).equals(bytes) });
  }
  return { changes: changes.sort((a, b) => order(a.path, b.path)), baseline: expected };
}

export async function applyOKF(root, remote, names, snapshot, reviewedPlan) {
  const plan = reviewedPlan || await planOKF(root, remote, names, snapshot);
  const file = join(resolve(root), '.vitrina/okf-baseline.json');
  const published = [];
  for (const change of plan.changes) {
    if (change.local && !(await readFile(change.local)).equals(change.bytes)) throw new Error('Local OKF changed before publication: ' + change.path);
    const current = await remote.read(change.path);
    if ((current === null) !== (change.before === null) || (current !== null && !Buffer.from(current).equals(change.before)))
      throw new Error(`Concurrent OKF change: ${change.path}; verified earlier: ${published.join(', ') || 'none'}`);
    if (change.changed) {
      await remote.writeMutable(change.path, change.bytes);
      const verified = await remote.read(change.path);
      if (verified === null || !Buffer.from(verified).equals(change.bytes))
        throw new Error(`OKF verification failed: ${change.path}; verified earlier: ${published.join(', ') || 'none'}`);
      published.push(change.path);
    }
    plan.baseline[change.path] = change.digest;
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    const temp = file + '.' + randomUUID();
    try { await writeFile(temp, JSON.stringify(plan.baseline, null, 2) + '\n', { mode: 0o600 }); await rename(temp, file); }
    finally { await rm(temp, { force: true }); }
  }
  return { published, unchanged: plan.changes.filter(change => !change.changed).map(change => change.path) };
}
