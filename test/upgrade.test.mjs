import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { upgradeInstance } from '../src/upgrade.mjs';
import pkg from '../package.json' with { type: 'json' };
import pin from '../src/viewer-pin.json' with { type: 'json' };

const name = '@neumark/vitrina', next = '99.0.0';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const read = async path => JSON.parse(await readFile(path, 'utf8'));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' });
const commit = cwd => {
  git(cwd, 'add', '.');
  git(cwd, '-c', 'user.name=Vitrina test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Fixture');
};
const temp = async t => {
  const root = await mkdtemp(join(tmpdir(), 'vitrina-upgrade-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  return root;
};
async function tree(root) {
  const files = {};
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true }))
    if (entry.isFile()) files[join(entry.parentPath, entry.name).slice(root.length)] = digest(await readFile(join(entry.parentPath, entry.name)));
  return files;
}

test('the packaged viewer checksum matches the package version and README quickstart', async () => {
  assert.equal(pin.tag, `v${pkg.version}`);
  const settings = JSON.parse(/```json\n([\s\S]*?)```/.exec(await readFile('README.md', 'utf8'))[1]);
  assert.deepEqual(settings.viewer, pin);
});

test('upgrade planning writes nothing and refuses unsafe targets', async t => {
  const root = await temp(t), configPath = join(root, 'config.json');
  await writeFile(configPath, '{}');
  await writeFile(join(root, 'package.json'), JSON.stringify({ dependencies: { [name]: '1.2.3' } }));
  await writeFile(join(root, 'package-lock.json'), JSON.stringify({ packages: { [`node_modules/${name}`]: { version: '1.2.3' } } }));
  await writeFile(join(root, 'viewer-release.json'), JSON.stringify({ tag: 'v1.2.3', sha256: '0'.repeat(64) }));
  git(root, 'init', '-q');
  commit(root);
  const before = await tree(root);
  assert.deepEqual(await upgradeInstance({ configPath, to: '1.10.0', dryRun: true }),
    { from: '1.2.3', to: '1.10.0', viewer: 'pinned archive', dryRun: true });
  assert.equal((await upgradeInstance({ configPath, to: '1.2.3' })).upToDate, true);
  await assert.rejects(upgradeInstance({ configPath, to: '1.2.2' }), /older than the installed 1\.2\.3/);
  for (const to of ['latest', '--global', '1.2', '']) await assert.rejects(upgradeInstance({ configPath, to }), /exact published version/);
  await assert.rejects(upgradeInstance({ configPath, to: '1.3.0', out: '..' }), /inside the instance/);
  assert.deepEqual(await tree(root), before);
  await writeFile(join(root, 'package.json'), JSON.stringify({ dependencies: { [name]: '1.2.3' }, edited: true }));
  await assert.rejects(upgradeInstance({ configPath, to: '1.3.0' }), /Commit or discard/);
});

test('upgrade replaces the package, viewer and index together or restores all of them', async t => {
  const root = await temp(t);
  // Repack this checkout as a later release with its own viewer archive and checksum.
  const [packed] = JSON.parse(execFileSync('npm', ['pack', '--json', '--pack-destination', root], { encoding: 'utf8' }));
  const oldPackage = join(root, packed.filename), source = join(root, 'source');
  await mkdir(source);
  execFileSync('tar', ['-xzf', oldPackage, '-C', source]);
  const release = join(source, 'package'), work = join(root, 'viewer');
  await writeFile(join(release, 'package.json'), JSON.stringify({ ...await read(join(release, 'package.json')), version: next }));
  const viewer = join(root, 'vitrina-viewer.zip');
  execFileSync(process.execPath, ['scripts/package-viewer.mjs', viewer], { stdio: 'pipe' });
  await mkdir(work);
  execFileSync('unzip', ['-q', viewer, '-d', work]);
  await writeFile(join(work, 'viewer-manifest.json'), JSON.stringify({ ...await read(join(work, 'viewer-manifest.json')), tag: `v${next}` }));
  execFileSync('zip', ['-q', viewer, 'viewer-manifest.json'], { cwd: work });
  const nextPin = { tag: `v${next}`, sha256: digest(await readFile(viewer)) };
  const repack = async (folder, checksum) => {
    await mkdir(join(root, folder));
    await writeFile(join(release, 'src/viewer-pin.json'), JSON.stringify(checksum));
    const [result] = JSON.parse(execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', join(root, folder)], { cwd: release, encoding: 'utf8' }));
    return join(root, folder, result.filename);
  };
  const broken = await repack('broken', { ...nextPin, sha256: '0'.repeat(64) });
  const good = await repack('good', nextPin);

  const shim = join(root, 'fetch.mjs');
  await writeFile(shim, `
    import { readFile } from 'node:fs/promises';
    globalThis.fetch = async url => {
      if (String(url) !== 'https://github.com/neumark/vitrina/releases/download/v${next}/vitrina-viewer.zip') throw new Error('Unexpected request');
      return new Response(await readFile(${JSON.stringify(viewer)}));
    };`);
  const instance = join(root, 'instance'), storage = join(root, 'storage');
  await mkdir(join(instance, 'library'), { recursive: true });
  await mkdir(storage);
  await writeFile(join(storage, 'one.pdf'), 'synthetic PDF');
  await writeFile(join(instance, 'library/index.md'), '# Library\n');
  await writeFile(join(instance, '.gitignore'), 'node_modules/\ndist/\n.vitrina/\n');
  await writeFile(join(instance, 'package.json'), JSON.stringify({ private: true, dependencies: {} }));
  await writeFile(join(instance, 'viewer-release.json'), JSON.stringify({ tag: 'v0.1.0', sha256: '1'.repeat(64) }));
  await writeFile(join(instance, 'config.json'), JSON.stringify({
    version: 1, site: { name: 'Upgrade fixture', basePath: '/vitrina/' }, libraryUrl: '/',
    directorySources: [{ id: 'storage', type: 'apache', url: '../' }], inventory: 'storage',
    operator: { storage: { type: 'local', root: '../storage' } },
  }));
  execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', oldPackage], { cwd: instance, stdio: 'pipe' });
  await mkdir(join(instance, 'dist'));
  await writeFile(join(instance, 'dist/marker'), 'previous release');
  git(instance, 'init', '-q');
  commit(instance);
  const version = async () => (await read(join(instance, 'node_modules', name, 'package.json'))).version;
  const cli = (...args) => JSON.parse(execFileSync(process.execPath, [join(instance, 'node_modules', name, 'bin/vitrina.mjs'), ...args], {
    cwd: instance, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, NODE_OPTIONS: `--import=${shim}` },
  }));
  const stored = await tree(storage);

  // The archive does not match the shipped checksum, so this fails after the package was installed.
  assert.throws(() => cli('upgrade', '--package', broken), /prepare-viewer failed: Viewer archive SHA-256 differs.*previous version was restored/s);
  assert.equal(git(instance, 'status', '--porcelain'), '');
  assert.equal(await version(), pkg.version);
  assert.equal(await readFile(join(instance, 'dist/marker'), 'utf8'), 'previous release');
  await assert.rejects(stat(join(instance, '.vitrina/upgrade')), { code: 'ENOENT' });

  // Started by the old package, which the upgrade replaces while it runs.
  const result = cli('upgrade', '--package', good);
  assert.equal(result.from, pkg.version);
  assert.equal(result.to, next);
  assert.equal(await version(), next);
  assert.deepEqual(await read(join(instance, 'viewer-release.json')), nextPin);
  assert.equal((await read(join(instance, 'dist/.viewer-release.json'))).tag, `v${next}`);
  assert.equal(result.items, 1);
  assert.equal(result.deployment.activated, false);
  assert.equal(await readFile(join(instance, '.vitrina/previous-dist/marker'), 'utf8'), 'previous release');
  assert.deepEqual(await tree(storage), stored);
  assert.match(result.next, new RegExp(`--activate --apply --review ${result.deployment.review}$`));
  // The digest from the staging directory still approves the release after it moved to dist.
  assert.equal(cli('deploy', '--activate', '--apply', '--review', result.deployment.review).activated, true);

  // Without a pin, the viewer comes from the installed package and nothing is downloaded.
  git(instance, 'rm', '-q', '--cached', 'viewer-release.json');
  await rm(join(instance, 'viewer-release.json'));
  commit(instance);
  const built = cli('upgrade', '--package', good);
  assert.equal(built.viewer, 'built from the package');
  assert.deepEqual(built.commit, ['package.json', 'package-lock.json']);
  assert.ok((await stat(join(instance, 'dist/app.js'))).size > 100_000);
  await assert.rejects(stat(join(instance, 'dist/.viewer-release.json')), { code: 'ENOENT' });
});
