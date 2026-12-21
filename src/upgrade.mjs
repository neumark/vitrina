// Moves an instance to a published release and stops at the deployment preview ([VIT-66](../tickets/VIT-66.md)).
import { execFile } from 'node:child_process';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { checkViewerPin } from './viewer-release.mjs';

const exec = promisify(execFile);
const name = '@neumark/vitrina';
const packageFiles = ['package.json', 'package-lock.json', 'viewer-release.json'];
const stable = /^\d+\.\d+\.\d+$/;
const json = value => JSON.stringify(value, null, 2) + '\n';
const readOptional = path => readFile(path).catch(error => {
  if (error.code === 'ENOENT') return null;
  throw error;
});
const exists = path => lstat(path).then(() => true, error => {
  if (error.code === 'ENOENT') return false;
  throw error;
});

function isOlder(a, b) {
  const [left, right] = [a, b].map(version => version.split('-')[0].split('.').map(Number));
  const index = left.findIndex((part, i) => part !== right[i]);
  return index >= 0 && left[index] < right[index];
}

async function npm(root, args, problem) {
  try { return (await exec('npm', args, { cwd: root, timeout: 300_000, maxBuffer: 10 * 1024 * 1024 })).stdout; }
  catch (error) { throw new Error(`${problem}: ${(error.stderr || error.message).trim().slice(0, 500)}`); }
}

// The new release does its own work, so its viewer, index format and config rules always match.
async function newCLI(root, args) {
  const cli = join(root, 'node_modules', name, 'bin/vitrina.mjs');
  try { return JSON.parse((await exec(process.execPath, [cli, ...args], { cwd: root, maxBuffer: 50 * 1024 * 1024 })).stdout); }
  catch (error) {
    let message = error.stderr?.trim() || error.message;
    try { message = JSON.parse(message.split('\n').at(-1)).error; } catch { /* Not a CLI error record. */ }
    throw new Error(`${args[0]} failed: ${message}`);
  }
}

async function plan(root, { to, packageArchive }) {
  const before = {};
  for (const file of packageFiles) before[file] = await readOptional(join(root, file));
  if (!before['package.json'] || !before['package-lock.json'])
    throw new Error('Upgrade requires an instance with package.json and package-lock.json');
  const manifest = JSON.parse(before['package.json']);
  const requested = manifest.dependencies?.[name] || manifest.devDependencies?.[name];
  if (!requested) throw new Error(`This project does not depend on ${name}`);
  const from = JSON.parse(before['package-lock.json']).packages?.[`node_modules/${name}`]?.version;
  if (!from) throw new Error(`package-lock.json has no installed ${name} version; run npm install first`);
  // Committed package files are the recovery point if the machine stops part-way.
  const { stdout } = await exec('git', ['status', '--porcelain=v1', '--', ...packageFiles], { cwd: root, timeout: 5000 });
  if (stdout) throw new Error('Commit or discard changes to package.json, package-lock.json and viewer-release.json before upgrading');

  let target;
  if (!packageArchive) {
    target = to ?? (await npm(root, ['view', `${name}@latest`, 'version'], 'Could not find the latest release')).trim();
    if (!stable.test(target)) throw new Error('--to requires an exact published version such as 1.2.3');
    if (isOlder(target, from)) throw new Error(`Version ${target} is older than the installed ${from}; use rollback to restore an earlier site`);
  }
  const pin = before['viewer-release.json'] && checkViewerPin(JSON.parse(before['viewer-release.json']));
  const current = !packageArchive && requested === target && from === target && (!pin || pin.tag === `v${target}`);
  return { before, from, target, pin, current };
}

export async function upgradeInstance({
  configPath = 'config.json', out = 'dist', operatorConfig, to, packageArchive, dryRun = false, progress = () => {},
} = {}) {
  const config = resolve(configPath), root = dirname(config), output = resolve(root, out);
  const fromRoot = relative(root, output);
  if (!fromRoot || fromRoot === '..' || fromRoot.startsWith('..' + sep)) throw new Error('--out must be a directory inside the instance');
  await lstat(config);
  const { before, from, target, pin, current } = await plan(root, { to, packageArchive });
  const summary = { from, to: target ?? 'package archive', viewer: pin ? 'pinned archive' : 'built from the package' };
  if (current) return { ...summary, upToDate: true };
  if (dryRun) return { ...summary, dryRun: true };

  const state = join(root, '.vitrina'), work = join(state, 'upgrade');
  await mkdir(state, { recursive: true, mode: 0o700 });
  await mkdir(work, { mode: 0o700 }).catch(error => {
    if (error.code !== 'EEXIST') throw error;
    throw new Error('Another upgrade is running or was interrupted. If none is running, restore the package files from Git, run npm ci and remove .vitrina/upgrade');
  });
  // Ctrl-C still stops the running step; staying alive lets the previous files be restored.
  const interrupted = () => progress('Stopping and restoring the previous version');
  process.on('SIGINT', interrupted);
  const staged = join(work, 'dist');
  const operator = operatorConfig ? ['--operator-config', resolve(operatorConfig)] : [];
  try {
    progress(`Installing ${name} ${summary.to}`);
    await npm(root, ['install', '--save-exact', '--ignore-scripts', '--no-audit', '--no-fund',
      packageArchive ? resolve(packageArchive) : `${name}@${target}`], 'Could not install the release');
    const installed = join(root, 'node_modules', name);
    const { version } = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8'));
    if (target && version !== target) throw new Error(`Installed version ${version} differs from ${target}`);
    if (pin) {
      const packaged = await readOptional(join(installed, 'src/viewer-pin.json'));
      if (!packaged) throw new Error(`Version ${version} does not include its viewer checksum; choose a newer release or update viewer-release.json by hand`);
      const next = checkViewerPin(JSON.parse(packaged));
      if (next.tag !== `v${version}`) throw new Error('The packaged viewer checksum is for a different version');
      await writeFile(join(root, 'viewer-release.json'), json(next));
    }
    await newCLI(root, ['check', '--config', config, ...operator]);
    progress(pin ? 'Downloading the viewer' : 'Building the viewer');
    await newCLI(root, [pin ? 'prepare-viewer' : 'build', '--config', config, '--out', staged]);
    progress('Listing stored files and building the index');
    const index = await newCLI(root, ['index', '--committed-okf', '--config', config, '--out', join(staged, 'data'), ...operator]);
    progress('Comparing with the live site; this can take a few minutes');
    const deployment = await newCLI(root, ['deploy', '--activate', '--config', config, '--out', staged, ...operator]);

    // Keep one earlier prepared release. Nothing above touched it.
    const previous = join(state, 'previous-dist');
    const replaced = await exists(output);
    if (replaced) {
      await rm(previous, { recursive: true, force: true });
      await rename(output, previous);
    }
    try {
      await mkdir(dirname(output), { recursive: true });
      await rename(staged, output);
    } catch (error) {
      if (replaced) await rename(previous, output);
      throw error;
    }
    return {
      ...summary, to: version, items: index.items, dirtyOKF: index.dirtyOKF, deployment,
      commit: packageFiles.filter(file => before[file]),
      next: ['npx --no-install vitrina deploy', ...(operatorConfig ? ['--operator-config', JSON.stringify(resolve(operatorConfig))] : []),
        '--config', JSON.stringify(relative(root, config)), '--out', JSON.stringify(fromRoot),
        '--activate --apply --review', deployment.review].join(' '),
    };
  } catch (error) {
    progress('Restoring the previous version');
    const restore = () => Promise.all(packageFiles.filter(file => before[file]).map(file => writeFile(join(root, file), before[file])));
    await restore();
    let advice = 'the previous version was restored';
    try {
      await npm(root, ['install', '--ignore-scripts', '--no-audit', '--no-fund'], 'Could not reinstall');
      await restore();
    } catch {
      await restore();
      advice = 'package files were restored, but run npm ci to reinstall the previous version';
    }
    throw new Error(`Upgrade stopped: ${error.message}. The live site was not changed and ${advice}`);
  } finally {
    process.off('SIGINT', interrupted);
    await rm(work, { recursive: true, force: true });
  }
}
