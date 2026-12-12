import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { prepareViewer } from '../src/viewer-release.mjs';
import { viewerArchiveFiles } from '../src/viewer-assets.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const tag = 'v9.8.7';
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'vitrina-viewer-release-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const configPath = join(root, 'config.json'), pinPath = join(root, 'viewer-release.json');
  await writeFile(configPath, JSON.stringify({
    version: 1, site: { name: 'Release fixture', basePath: '/vitrina/' }, libraryUrl: '/',
    directorySources: [{ id: 'legacy', type: 'apache', url: '../' }], inventory: 'legacy',
    operator: { storage: { type: 'local', root: 'storage' } },
  }));
  const work = join(root, 'archive-src');
  await mkdir(join(work, 'schemas'), { recursive: true });
  const assets = {};
  for (const name of viewerArchiveFiles) {
    const bytes = 'fixture ' + name;
    await writeFile(join(work, name), bytes);
    assets[name] = digest(bytes);
  }
  const archive = join(root, 'viewer.zip');
  async function pack({ catalogVersion = 1, extra = [] } = {}) {
    await rm(archive, { force: true });
    await writeFile(join(work, 'viewer-manifest.json'), JSON.stringify({ tag, format: 1, configVersion: 1, catalogVersion, assets }));
    execFileSync('zip', ['-q', archive, 'viewer-manifest.json', ...viewerArchiveFiles, ...extra], { cwd: work });
    await writeFile(pinPath, JSON.stringify({ tag, sha256: digest(await readFile(archive)) }));
  }
  return { root, configPath, pinPath, work, archive, pack };
}

test('viewer preparation pins the download, validates entries and never publishes operator settings', async t => {
  const { root, configPath, pinPath, work, archive, pack } = await fixture(t);
  const out = join(root, 'dist');
  const fetcher = async url => {
    assert.equal(url.href, `https://github.com/neumark/vitrina/releases/download/${tag}/vitrina-viewer.zip`);
    return new Response(await readFile(archive));
  };
  await pack({ catalogVersion: 99 });
  await assert.rejects(prepareViewer({ configPath, out, fetcher }), /incompatible/);
  await writeFile(join(work, '.env'), 'synthetic secret');
  await pack({ extra: ['.env'] });
  await assert.rejects(prepareViewer({ configPath, out, fetcher }), /unexpected/i);
  await pack();
  await writeFile(pinPath, JSON.stringify({ tag, sha256: '0'.repeat(64) }));
  await assert.rejects(prepareViewer({ configPath, out, fetcher }), /differs/);
  await pack();
  await assert.rejects(prepareViewer({
    configPath, out, fetcher: () => Response.redirect('https://unrelated.example/file.zip'),
  }), /outside GitHub/);
  await prepareViewer({ configPath, out, fetcher });
  assert.equal(await readFile(join(out, 'app.js'), 'utf8'), 'fixture app.js');
  assert.equal(JSON.parse(await readFile(join(out, 'config.json'), 'utf8')).operator, undefined);
  await assert.rejects(prepareViewer({ configPath, out, fetcher }), { code: 'EEXIST' });
});

test('a packed CLI prepares the pinned viewer, activates two releases and rolls back', async t => {
  const { root, pinPath } = await fixture(t);
  const archive = join(root, 'vitrina-viewer.zip');
  const pin = JSON.parse(execFileSync(process.execPath, ['scripts/package-viewer.mjs', archive], { encoding: 'utf8' }));
  const [pkg] = JSON.parse(execFileSync('npm', ['pack', '--json', '--pack-destination', root], { encoding: 'utf8' }));
  assert.equal(pin.tag, `v${pkg.version}`);
  assert.equal(pin.sha256, digest(await readFile(archive)));
  await writeFile(pinPath, JSON.stringify(pin));
  await execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', join(root, pkg.filename)], {
    cwd: root, timeout: 45_000, stdio: 'pipe',
  });
  const shim = join(root, 'release-fixture.mjs');
  await writeFile(shim, `
    import { readFile } from 'node:fs/promises';
    globalThis.fetch = async url => {
      if (url.href !== 'https://github.com/neumark/vitrina/releases/download/${pin.tag}/vitrina-viewer.zip') throw new Error('Unexpected request');
      return new Response(await readFile(${JSON.stringify(archive)}));
    };`);
  const cli = (...args) => JSON.parse(execFileSync(process.execPath, [
    '--import', shim, join(root, 'node_modules/@neumark/vitrina/bin/vitrina.mjs'), ...args,
  ], { cwd: root, encoding: 'utf8', timeout: 30_000, stdio: 'pipe' }));
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  await mkdir(join(root, 'storage'));
  await mkdir(join(root, 'library'));
  await writeFile(join(root, 'library/index.md'), '# Empty library\n');
  git('init', '-q');
  await writeFile(join(root, '.gitignore'), '.vitrina/\n.env\ndist/\nnode_modules/\n');
  const skills = cli('install-skills');
  assert.deepEqual(skills.actions.map(result => result.action), ['create', 'create', 'create']);
  assert.ok(cli('install-skills').actions.every(result => result.action === 'unchanged'));
  const visible = git('ls-files', '--others', '--exclude-standard').toString().split('\n');
  for (const name of [skills.manifest, ...skills.actions.map(item => item.path)]) assert.ok(visible.includes(name));
  git('add', 'library');
  git('-c', 'user.name=Vitrina test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Library');
  assert.equal(cli('prepare-viewer').tag, pin.tag);
  cli('index', '--committed-okf');
  const app = join(root, 'dist/app.js'), appBytes = await readFile(app);
  await writeFile(app, 'unexpected edit');
  assert.throws(() => cli('deploy', '--activate'), /Prepared viewer asset was modified/);
  await writeFile(app, appBytes);
  const approval = cli('deploy', '--activate').review;
  assert.throws(() => cli('deploy', '--require-review', '--apply', '--activate'), /--review digest/);
  assert.throws(() => cli('deploy', '--apply', '--activate', '--review', 'old'), /Deployment plan changed/);
  const first = cli('deploy', '--require-review', '--apply', '--activate', '--review', approval);
  assert.ok(first.staged.every(path => !path.includes('.agents') && !path.includes('SKILL.md')));
  if (process.env.VITRINA_INSTANCE_DEPLOY_WRAPPER) {
    await mkdir(join(root, 'scripts'));
    const wrapper = join(root, 'scripts/deploy.sh');
    await copyFile(process.env.VITRINA_INSTANCE_DEPLOY_WRAPPER, wrapper);
    const dryRun = JSON.parse(execFileSync('bash', [wrapper, '--activate'], { cwd: root, encoding: 'utf8' }));
    assert.ok([...dryRun.paths, ...dryRun.okfPaths].every(path => !path.includes('.agents') && !path.includes('SKILL.md')));
  }
  await writeFile(join(root, 'storage/second.pdf'), 'synthetic PDF');
  cli('index', '--committed-okf');
  const second = cli('deploy', '--apply', '--activate');
  assert.equal(second.previousAppId, first.appId);
  assert.equal(cli('rollback', '--app-id', first.appId, '--apply').activated, true);
  assert.match(await readFile(join(root, 'storage/vitrina/index.html'), 'utf8'), new RegExp(first.appId));

  const newRoot = join(root, 'new-instance'), settings = join(root, 'settings.json');
  await writeFile(settings, JSON.stringify({
    config: JSON.parse(await readFile(join(root, 'config.json'), 'utf8')),
    viewer: JSON.parse(await readFile(join(root, 'viewer-release.json'), 'utf8')),
  }));
  const initArgs = ['init', '--directory', newRoot, '--settings', settings, '--package', join(root, pkg.filename)];
  assert.equal(cli(...initArgs).dryRun, true);
  await assert.rejects(stat(newRoot), { code: 'ENOENT' });
  assert.equal(cli(...initArgs, '--apply').dryRun, false);
  assert.equal((await stat(join(newRoot, '.env'))).mode & 0o777, 0o600);
  assert.equal(cli('adopt', '--directory', newRoot).credentialsConfigured, false);
  const original = await readFile(join(newRoot, 'config.json'));
  assert.throws(() => cli(...initArgs, '--apply'), /new or empty local directory/);
  assert.deepEqual(await readFile(join(newRoot, 'config.json')), original);
  assert.ok(await stat(join(newRoot, 'package-lock.json')));
});
