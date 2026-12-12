// Installs package-owned skill files with conflict preflight and recovery ([VIT-31](../tickets/VIT-31.md)).
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdir, lstat, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import pkg from '../package.json' with { type: 'json' };

const manifestName = '.agents/skills/.vitrina-install.json';
const journalName = '.vitrina/skills-pending.json';
const names = ['upload-file', 'upload-with-transcript', 'find-file'];
const digest = value => createHash('sha256').update(value).digest('hex');
const checksum = /^[a-f0-9]{64}$/;
const managedPath = /^\.agents\/skills\/[a-z0-9-]+\/SKILL\.md$/;

async function fileState(root, path) {
  const parts = path.split('/');
  let destination = root;
  for (const [index, part] of parts.entries()) {
    destination = join(destination, part);
    try {
      const info = await lstat(destination);
      if (info.isSymbolicLink() || (index === parts.length - 1
        ? !info.isFile() || info.size > 256 * 1024 : !info.isDirectory()))
        throw new Error('Unsafe skill installation path: ' + path);
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }
  return readFile(destination);
}

async function atomicWrite(file, bytes) {
  await mkdir(dirname(file), { recursive: true });
  const temp = file + '.' + randomUUID();
  try {
    await writeFile(temp, bytes, { flag: 'wx' });
    await rename(temp, file);
  } finally { await rm(temp, { force: true }); }
}

function assertTrackedPaths(root, paths) {
  const result = spawnSync('git', ['check-ignore', '--no-index', '--', ...paths], { cwd: root, encoding: 'utf8' });
  if (result.status === 0) throw new Error('Skill files must be Git-visible: ' + result.stdout.trim());
  if (result.status !== 1) throw new Error('Skill installation requires an initialized Git instance');
}

async function templates() {
  const files = new Map();
  for (const name of names) {
    const body = await readFile(new URL(`../templates/skills/${name}/SKILL.md`, import.meta.url), 'utf8');
    const bytes = Buffer.from(body + `\nBefore invoking the CLI, verify with \`npm ls @neumark/vitrina --depth=0\` that this instance uses Vitrina ${pkg.version} or newer. If the CLI is older or the required operation is missing, stop and report the mismatch.\n`);
    files.set(`.agents/skills/${name}/SKILL.md`, bytes);
  }
  return files;
}

function parseManifest(bytes) {
  if (!bytes) return { files: {} };
  const manifest = JSON.parse(bytes);
  if (manifest.version !== 1 || !manifest.files || Object.entries(manifest.files).some(([path, hash]) =>
    !managedPath.test(path) || !checksum.test(hash)))
    throw new Error('Invalid installed skill manifest');
  return manifest;
}

export async function installSkills({ configPath = 'config.json', dryRun = false } = {}) {
  const root = dirname(resolve(configPath));
  const targets = await templates();
  assertTrackedPaths(root, [...targets.keys(), manifestName]);
  const lock = join(root, '.vitrina/skills.lock');
  await fileState(root, journalName); // also checks the state directory for symlinks
  if (!dryRun) {
    await mkdir(dirname(lock), { recursive: true, mode: 0o700 });
    try { await writeFile(lock, String(process.pid), { flag: 'wx', mode: 0o600 }); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      throw new Error('Another skill install is active or was interrupted. Verify the process is stopped and remove .vitrina/skills.lock to recover.');
    }
  }
  try {
    const previousBytes = await fileState(root, manifestName);
    const previous = parseManifest(previousBytes);
    const desired = {
      version: 1, templateVersion: pkg.version, minimumCliVersion: pkg.version, files: { ...previous.files },
    };
    for (const [path, bytes] of targets) desired.files[path] = digest(bytes);
    const receipt = Buffer.from(JSON.stringify(desired, null, 2) + '\n');
    const pendingBytes = await fileState(root, journalName);
    const pending = pendingBytes && JSON.parse(pendingBytes);
    const installedDigest = previousBytes && digest(previousBytes);
    if (pending && (pending.next !== digest(receipt) || !pending.before ||
      (pending.installed !== installedDigest && pending.next !== installedDigest)))
      throw new Error('Interrupted skill install differs from this package; retry using its original package');

    const actions = [], before = {};
    for (const [path, bytes] of targets) {
      const existing = await fileState(root, path), current = existing && digest(existing);
      before[path] = current;
      const planned = desired.files[path];
      const known = pending ? (pending.before[path] === current || current === planned) : previous.files[path] === current;
      if (existing && !known) throw new Error('Skill conflict; no skill files written: ' + path);
      actions.push({ path, action: !existing ? 'create' : planned === current ? 'unchanged' : 'update' });
      if (pending && !existing && pending.before[path] !== null) throw new Error('Skill changed after interrupted install: ' + path);
      if (!bytes.length) throw new Error('Empty packaged skill: ' + path);
    }
    for (const path of Object.keys(previous.files)) if (!targets.has(path)) actions.push({ path, action: 'obsolete' });
    const manifestChanged = !previousBytes?.equals(receipt);
    if (dryRun || (!manifestChanged && !pending && actions.every(entry => ['unchanged', 'obsolete'].includes(entry.action))))
      return { dryRun, actions, manifest: manifestName };

    if (!pending) {
      await atomicWrite(join(root, journalName), JSON.stringify({ next: digest(receipt), installed: installedDigest, before }) + '\n');
    }
    for (const { path, action } of actions) {
      if (action !== 'create' && action !== 'update') continue;
      const existing = await fileState(root, path);
      if ((existing && digest(existing)) !== before[path]) throw new Error('Skill changed since preflight: ' + path);
      await atomicWrite(join(root, path), targets.get(path));
    }
    if (manifestChanged) {
      const current = await fileState(root, manifestName);
      if ((current && digest(current)) !== installedDigest) throw new Error('Skill manifest changed since preflight');
      await atomicWrite(join(root, manifestName), receipt);
    }
    await rm(join(root, journalName), { force: true });
    return { dryRun, actions, manifest: manifestName };
  } finally { if (!dryRun) await rm(lock, { force: true }); }
}
