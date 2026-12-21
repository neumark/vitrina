// Scaffolds an instance without overwriting an existing project ([VIT-44](../tickets/VIT-44.md)).
import { execFile } from 'node:child_process';
import { lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import pkg from '../package.json' with { type: 'json' };
import { checkConfig } from './core.mjs';
import { prepareViewer, checkViewerPin } from './viewer-release.mjs';
import { installSkills } from './install-skills.mjs';
import { buildIndex } from './indexer.mjs';
import { readCredentials } from './node-tools.mjs';
import { loadOperatorConfig } from './operator.mjs';
import { boxIdentity } from './storagebox.mjs';

const exec = promisify(execFile);
const envTemplate = '# Data only: never execute or shell-source this file.\nVITRINA_STORAGEBOX_USER=\nVITRINA_STORAGEBOX_PASSWORD=\n';
const gitignore = 'node_modules/\ndist/\n.env\n.env.*\n!.env.example\n.vitrina/\n/storagebox-subvolume-key\n';
const instructions = `# Vitrina instance

Keep the subvolume SSH key and .vitrina/operator.json out of Git.
Legacy WebDAV credentials belong only in the ignored .env; never print or shell-source it.
Review and commit library/ Markdown before indexing. Keep media out of Git.
Use npm run refresh to prepare a release and npm run deploy to review its
destinations. Activate only after explicit approval.
`;
const json = value => JSON.stringify(value, null, 2) + '\n';

async function emptyTarget(root) {
  try {
    const info = await lstat(root);
    if (!info.isDirectory() || info.isSymbolicLink() || (await readdir(root)).length)
      throw new Error('Instance destination must be a new or empty local directory');
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
}

export async function inspectInstance(directory) {
  const root = resolve(directory), path = join(root, 'config.json');
  const target = await lstat(root);
  if (!target.isDirectory() || target.isSymbolicLink()) throw new Error('Select the actual instance directory');
  const top = await exec('git', ['rev-parse', '--show-toplevel'], { cwd: root, timeout: 5000 });
  if (await realpath(top.stdout.trim()) !== await realpath(root)) throw new Error('Select the root of the instance Git repository');
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 256 * 1024) throw new Error('Unsafe instance config');
  const { config } = await loadOperatorConfig(path);
  const storage = config.operator?.storage;
  const credentialsConfigured = storage?.type === 'storagebox'
    ? await boxIdentity(storage, root).then(() => true, () => false)
    : Boolean((await readCredentials(join(root, '.env'))).username);
  const status = await exec('git', ['status', '--porcelain=v1', '-z', '--', 'library'], { cwd: root, timeout: 5000 });
  return { root, name: config.site.name, appPath: config.site.basePath, credentialsConfigured, dirtyOKF: Boolean(status.stdout.length) };
}

export async function scaffoldInstance(directory, settings, { apply = false, packageArchive } = {}) {
  if (typeof directory !== 'string' || !directory) throw new Error('Select a new local project directory');
  const requested = resolve(directory), parent = await realpath(dirname(requested)), root = join(parent, basename(requested));
  if (requested === dirname(requested)) throw new Error('Cannot initialize a filesystem root');
  const config = checkConfig(settings.config), viewer = checkViewerPin(settings.viewer);
  await emptyTarget(root);
  const files = ['config.json', 'viewer-release.json', 'package.json', 'package-lock.json', '.gitignore',
    '.env', '.env.example', 'AGENTS.md', 'library/index.md', '.agents/skills/'];
  if (!apply) return { root, files, viewer, dryRun: true };
  const dependency = packageArchive ? 'file:' + resolve(packageArchive) : pkg.version;
  const manifest = {
    name: 'vitrina-instance', private: true, engines: { node: '>=22' },
    dependencies: { '@neumark/vitrina': dependency },
    scripts: {
      admin: 'vitrina admin', check: 'vitrina check', build: 'vitrina prepare-viewer',
      refresh: 'vitrina refresh', deploy: 'vitrina deploy --require-review', rollback: 'vitrina rollback --require-review',
      'process-incoming': 'vitrina process-incoming',
    },
  };
  const temp = await mkdtemp(join(parent, '.vitrina-instance-'));
  try {
    await mkdir(join(temp, 'library'));
    for (const [file, contents] of Object.entries({
      '.gitignore': gitignore, 'AGENTS.md': instructions,
      'package.json': json(manifest), 'config.json': json(config), 'viewer-release.json': json(viewer),
      '.env.example': envTemplate, 'library/index.md': '---\nokf_version: "0.3"\ntitle: Library\n---\n\n# Library\n',
    })) {
      await writeFile(join(temp, file), contents, { flag: 'wx' });
    }
    await exec('git', ['init', '-q'], { cwd: temp, timeout: 5000 });
    await exec('git', ['check-ignore', '--quiet', '--', '.env'], { cwd: temp, timeout: 5000 });
    await writeFile(join(temp, '.env'), envTemplate, { mode: 0o600, flag: 'wx' });
    try { await exec('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: temp, timeout: 90_000 }); }
    catch { throw new Error(`Could not install pinned Vitrina ${pkg.version}; check the package release and npm access`); }
    const installedRoot = join(temp, 'node_modules/@neumark/vitrina');
    await lstat(join(installedRoot, 'src/instance.mjs')).catch(() => {
      throw new Error('The selected npm package does not contain this installer; use its published version or a reviewed development archive');
    });
    await installSkills({ configPath: join(temp, 'config.json') });
    await emptyTarget(root);
    await rename(temp, root);
  } catch (error) {
    await rm(temp, { force: true, recursive: true });
    throw error;
  }
  return { root, files, viewer, dryRun: false };
}

export async function refreshInstance(directory, { configPath, out } = {}) {
  const root = resolve(directory), config = resolve(root, configPath || 'config.json'), output = resolve(root, out || 'dist');
  let existing = true;
  try {
    await lstat(output);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    existing = false;
  }
  if (!existing) await prepareViewer({ configPath: config, out: output });
  else {
    const pin = checkViewerPin(JSON.parse(await readFile(join(dirname(config), 'viewer-release.json'), 'utf8')));
    const staged = JSON.parse(await readFile(join(output, '.viewer-release.json'), 'utf8').catch(() => {
      throw new Error('Use a new staging directory or prepare the pinned archive before refreshing');
    }));
    if (pin.sha256 !== staged.sha256 || pin.tag !== staged.tag) throw new Error('Viewer pin changed; prepare a new staging directory');
  }
  return buildIndex(config, join(output, 'data'), { committedOKF: true });
}
