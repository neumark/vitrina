import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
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
  const { root, archive, pack } = await fixture(t);
  await pack();
  const [pkg] = JSON.parse(execFileSync('npm', ['pack', '--json', '--pack-destination', root], { encoding: 'utf8' }));
  await execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', join(root, pkg.filename)], {
    cwd: root, timeout: 45_000, stdio: 'pipe',
  });
  const shim = join(root, 'release-fixture.mjs');
  await writeFile(shim, `
    import { readFile } from 'node:fs/promises';
    globalThis.fetch = async url => {
      if (url.href !== 'https://github.com/neumark/vitrina/releases/download/${tag}/vitrina-viewer.zip') throw new Error('Unexpected request');
      return new Response(await readFile(${JSON.stringify(archive)}));
    };`);
  const cli = (...args) => JSON.parse(execFileSync(process.execPath, [
    '--import', shim, join(root, 'node_modules/@neumark/vitrina/bin/vitrina.mjs'), ...args,
  ], { cwd: root, encoding: 'utf8', timeout: 30_000 }));
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  await mkdir(join(root, 'storage'));
  await mkdir(join(root, 'library'));
  await writeFile(join(root, 'library/index.md'), '# Empty library\n');
  git('init', '-q');
  git('add', 'library');
  git('-c', 'user.name=Vitrina test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Library');
  assert.equal(cli('prepare-viewer').tag, tag);
  cli('index', '--committed-okf');
  const first = cli('deploy', '--apply', '--activate');
  await writeFile(join(root, 'storage/second.pdf'), 'synthetic PDF');
  cli('index', '--committed-okf');
  const second = cli('deploy', '--apply', '--activate');
  assert.equal(second.previousAppId, first.appId);
  assert.equal(cli('rollback', '--app-id', first.appId, '--apply').activated, true);
  assert.match(await readFile(join(root, 'storage/vitrina/index.html'), 'utf8'), new RegExp(first.appId));
});
