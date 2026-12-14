import { readCommittedOKF } from '../src/committed-okf.mjs';
import { buildFulltext } from '../src/fulltext.mjs';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildSuggestions } from '../src/suggestions.mjs';
import { planDeploy, deploy, deployTransport, rollback, bootstrapFor } from '../src/deploy.mjs';
import { createHash } from 'node:crypto';

const schemaNames = ['catalog-pointer', 'catalog', 'config', 'descriptions', 'directory', 'metadata', 'snapshot'].map(name => `schemas/${name}.schema.json`);
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'vitrina-deploy-'));
  const storage = join(root, 'storage'), dist = join(root, 'dist'), data = join(dist, 'data/releases/data-1');
  await mkdir(storage); await mkdir(data, { recursive: true }); await mkdir(join(dist, 'schemas'));
  await mkdir(join(root, 'library'));
  const config = {
    version: 1, site: { name: 'Family', basePath: '/vitrina/' }, libraryUrl: '/',
    directorySources: [{ id: 'files', type: 'json', url: '../files.json' }], inventory: 'files',
    display: { title: 'title', tags: 'tags' }, operator: { storage: { type: 'local', root: 'storage' } },
  };
  await writeFile(join(root, 'config.json'), JSON.stringify(config));
  const { operator, ...publicConfig } = config;
  await writeFile(join(dist, 'config.json'), JSON.stringify({ ...publicConfig, catalogUrl: '/vitrina/data/current.json' }));
  for (const name of ['app.js', 'fulltext-worker.js', 'sqlite3.wasm', 'sqlite3.LICENSE.md', 'style.css', 'favicon-16.png', 'favicon-32.png', 'apple-touch-icon.png', 'index.html'])
    await writeFile(join(dist, name), `synthetic ${name}`);
  for (const name of schemaNames) await writeFile(join(dist, name), '{}');
  const catalog = { version: 1, builtAt: '2026-12-10T00:00:00Z', diagnostics: [], sources: [], items: [{ path: '/bare.mp4', metadata: {}, provenance: {} }] };
  const suggestions = await buildSuggestions(catalog, config);
  await writeFile(join(data, 'catalog.json'), JSON.stringify(catalog));
  await writeFile(join(data, 'suggestions.json'), JSON.stringify(suggestions));
  await writeFile(join(data, 'browse.json'), JSON.stringify({ version: 1, catalogHash: suggestions.catalogHash, folders: [] }));
  await writeFile(join(root,'library/index.md'),'---\nokf_version: "0.3"\n---\n# Old\n\n- [New](collection/)\n');
  for (const args of [['init','-q'],['add','library'],['-c','user.name=Tests','-c','user.email=test@example.invalid','commit','-qm','notes']]) execFileSync('git',args,{cwd:root});
  const {okfCommit, okfTree} = readCommittedOKF(root);
  const okf = {okfCommit,okfTree,inventoryScannedAt:catalog.builtAt};
  const sqlite = {releaseId:'data-1',catalogHash:suggestions.catalogHash};
  await buildFulltext(catalog,config,join(data,'fulltext.sqlite'),okf,{groups:[],releaseId:sqlite.releaseId});
  await writeFile(join(dist, 'data/current.json'), JSON.stringify({ version: 1, okf, sqlite, fullTextUrl:'releases/data-1/fulltext.sqlite', catalogUrl: 'releases/data-1/catalog.json', suggestionsUrl: 'releases/data-1/suggestions.json', browseUrl: 'releases/data-1/browse.json' }));
  await mkdir(join(storage, 'vitrina/data'), { recursive: true });
  await writeFile(join(storage, 'vitrina/data/current.json'), 'previous live pointer');
  await writeFile(join(storage, 'vitrina/index.html'), 'previous live entry');
  await writeFile(join(storage, 'video.mp4'), 'contributor media');
  return { root, storage, dist, config };
}

test('dry-run lists exact immutable app/data assets without changing the live pointer', async () => {
  const { root, storage, dist } = await fixture();
  const plan = await planDeploy(join(root, 'config.json'), dist);
  assert.equal(plan.entries.length, 22);
  assert.equal(plan.entries.at(-1).name, 'index.html');
  const preview = await deploy(join(root, 'config.json'), dist);
  assert.equal(preview.dryRun, true);
  assert.equal(preview.activated, false);
  assert.ok(preview.paths.every(path => path.startsWith('/vitrina/releases/') || path.startsWith('/vitrina/data/releases/')));
  assert.equal(await readFile(join(storage, 'vitrina/data/current.json'), 'utf8'), 'previous live pointer');
});

test('staging retries safely and refuses conflicting immutable remote bytes', async () => {
  const { root, storage, dist } = await fixture();
  const first = await deploy(join(root, 'config.json'), dist, { apply: true });
  assert.equal(first.activated, false);
  assert.equal(first.staged.length, 22);
  assert.equal((await deploy(join(root, 'config.json'), dist, { apply: true })).staged.length, 0);
  assert.equal(await readFile(join(storage, 'video.mp4'), 'utf8'), 'contributor media');
  assert.equal(await readFile(join(storage, 'vitrina/data/current.json'), 'utf8'), 'previous live pointer');
  assert.equal(await readFile(join(storage, 'vitrina/index.html'), 'utf8'), 'previous live entry');
  const path = join(storage, first.staged[0].slice(1));
  await writeFile(path, 'different');
  await assert.rejects(deploy(join(root, 'config.json'), dist), /Immutable remote release conflict/);
});

test('failed staging preserves previous pointer and unrelated media', async () => {
  const { root, storage, dist } = await fixture();
  const remoteFiles = new Map(), writes = [];
  const remote = { read: async path => remoteFiles.get(path) ?? null, writeImmutable: async (path, file) => {
    if (writes.length === 2) throw new Error('transfer interrupted');
    writes.push(path); remoteFiles.set(path, Buffer.isBuffer(file) ? file : await readFile(file));
  } };
  await assert.rejects(deploy(join(root, 'config.json'), dist, { remote, apply: true }), /transfer interrupted/);
  assert.equal(writes.length, 2);
  assert.equal(await readFile(join(storage, 'vitrina/data/current.json'), 'utf8'), 'previous live pointer');
  assert.equal(await readFile(join(storage, 'vitrina/index.html'), 'utf8'), 'previous live entry');
  assert.equal(await readFile(join(storage, 'video.mp4'), 'utf8'), 'contributor media');
});

test('mismatched release hashes and unsafe app paths fail before writes', async () => {
  const { root, dist } = await fixture();
  await writeFile(join(dist, 'data/releases/data-1/browse.json'), '{"catalogHash":"wrong"}');
  await assert.rejects(planDeploy(join(root, 'config.json'), dist), /does not match/);
  const { root: legacy, dist: legacyDist } = await fixture();
  const config = JSON.parse(await readFile(join(legacy, 'config.json'), 'utf8'));
  delete config.site.basePath; config.site.url = 'https://family.test/index.html';
  await writeFile(join(legacy, 'config.json'), JSON.stringify(config));
  await assert.rejects(planDeploy(join(legacy, 'config.json'), legacyDist), /--app-path/);
});

test('explicit activation pins app shell to immutable data and switches entry last', async () => {
  const { root, storage, dist } = await fixture();
  const result = await deploy(join(root, 'config.json'), dist, { apply: true, activate: true });
  assert.equal(result.activated, true);
  assert.equal(result.entryPoint, '/vitrina/index.html');
  assert.match(await readFile(join(storage, 'vitrina/index.html'), 'utf8'), new RegExp(`releases/${result.appId}/index.html`));
  const shellConfig = JSON.parse(await readFile(join(storage, `vitrina/releases/${result.appId}/config.json`), 'utf8'));
  assert.equal(shellConfig.catalogUrl, '/vitrina/data/releases/data-1/current.json');
  const pinned = JSON.parse(await readFile(join(storage, 'vitrina/data/releases/data-1/current.json'), 'utf8'));
  assert.equal(pinned.catalogUrl, 'catalog.json');
  assert.equal(await readFile(join(storage, 'vitrina/data/current.json'), 'utf8'), 'previous live pointer');
  assert.equal(await readFile(join(storage, 'video.mp4'), 'utf8'), 'contributor media');
});

test('failed final switch restores previous entry without altering old data pointer', async () => {
  const { root, storage, dist } = await fixture();
  const staged = new Map([['/vitrina/index.html', Buffer.from('previous live entry')]]);
  let first = true;
  const remote = {
    read: async path => staged.get(path) ?? null,
    writeImmutable: async (path, file) => { staged.set(path, Buffer.isBuffer(file) ? file : await readFile(file)); },
    writeMutable: async (path, bytes) => {
      staged.set(path, bytes);
      if (first && path === '/vitrina/index.html') { first = false; throw new Error('injected final-switch failure'); }
    },
    removeOwned: async path => { staged.delete(path); },
  };
  await assert.rejects(deploy(join(root, 'config.json'), dist, { apply: true, activate: true, remote }), /previous entry point was restored/);
  assert.equal(staged.get('/vitrina/index.html').toString(), 'previous live entry');
  assert.equal(await readFile(join(storage, 'vitrina/data/current.json'), 'utf8'), 'previous live pointer');
  assert.equal(await readFile(join(storage, 'video.mp4'), 'utf8'), 'contributor media');
});

test('reviewed OKF is published before the final entry switch; drift blocks it', async () => {
  const { root, storage, dist } = await fixture();
  const old = '---\nokf_version: "0.3"\n---\n# Old\n', updated = old + '\n- [New](collection/)\n';
  await writeFile(join(root, 'library/index.md'), updated);
  await writeFile(join(storage, 'index.md'), old);
  await mkdir(join(root, '.vitrina'));
  await writeFile(join(root, '.vitrina/okf-baseline.json'), JSON.stringify({ '/index.md': createHash('sha256').update(old).digest('hex') }));
  const transport = deployTransport({ type: 'local', root: storage }), writes = [];
  const remote = { ...transport, writeMutable: async (path, bytes) => { writes.push(path); await transport.writeMutable(path, bytes); } };
  const options = { apply: true, activate: true, remote };
  const result = await deploy(join(root, 'config.json'), dist, options);
  assert.deepEqual(result.publishedOKF, ['/index.md']);
  assert.deepEqual(writes, ['/index.md', '/vitrina/index.html']);
  assert.equal(await readFile(join(storage, 'index.md'), 'utf8'), updated);
  const another = await fixture();
  await writeFile(join(another.root, 'library/index.md'), updated);
  await writeFile(join(another.storage, 'index.md'), 'concurrent remote change');
  await mkdir(join(another.root, '.vitrina'));
  await writeFile(join(another.root, '.vitrina/okf-baseline.json'), JSON.stringify({ '/index.md': createHash('sha256').update(old).digest('hex') }));
  await assert.rejects(deploy(join(another.root, 'config.json'), another.dist, { apply: true, activate: true }), /Remote OKF drift/);
  assert.equal(await readFile(join(another.storage, 'vitrina/index.html'), 'utf8'), 'previous live entry');
});

test('manual rollback verifies retained app/data and restores an earlier app entry', async () => {
  const { root, storage, dist } = await fixture();
  const configPath = join(root, 'config.json'), options = { apply: true, activate: true };
  const first = await deploy(configPath, dist, options);
  await writeFile(join(dist, 'app.js'), 'new synthetic app version');
  const second = await deploy(configPath, dist, options);
  assert.notEqual(first.appId, second.appId);
  assert.equal(second.previousAppId, first.appId);
  const preview = await rollback(configPath, first.appId);
  assert.equal(preview.dryRun, true);
  assert.equal(preview.activated, false);
  const result = await rollback(configPath, first.appId, { apply: true });
  assert.equal(result.activated, true);
  assert.equal(await readFile(join(storage, 'vitrina/index.html'), 'utf8'), bootstrapFor(first.appId).toString());
  assert.equal(await readFile(join(storage, 'video.mp4'), 'utf8'), 'contributor media');
  await writeFile(join(storage, `vitrina/releases/${second.appId}/app.js`), 'corrupted new app');
  await assert.rejects(rollback(configPath, second.appId), /do not match release ID/);
  assert.equal(await readFile(join(storage, 'vitrina/index.html'), 'utf8'), bootstrapFor(first.appId).toString());
});

test('failures at data and shell staging boundaries preserve the prior entry', async () => {
  for (const failAt of Array.from({ length: 22 }, (_, index) => index + 1)) {
    const { root, storage, dist } = await fixture();
    let writes = 0;
    const staged = new Map([['/vitrina/index.html', Buffer.from('previous live entry')]]);
    const remote = { read: async path => staged.get(path) ?? null,
      writeImmutable: async (path, file) => {
        if (++writes === failAt) throw new Error('injected immutable failure');
        staged.set(path, Buffer.isBuffer(file) ? file : await readFile(file));
      },
      writeMutable: async () => { throw new Error('entry should not switch'); },
    };
    await assert.rejects(deploy(join(root, 'config.json'), dist, { apply: true, activate: true, remote }), /injected immutable failure/);
    assert.equal(staged.get('/vitrina/index.html').toString(), 'previous live entry');
    assert.equal(await readFile(join(storage, 'video.mp4'), 'utf8'), 'contributor media');
  }
});

test('a failed manual rollback restores the currently active entry', async () => {
  const { root, storage, dist } = await fixture();
  const configPath = join(root, 'config.json'), options = { apply: true, activate: true };
  const first = await deploy(configPath, dist, options);
  await writeFile(join(dist, 'app.js'), 'second app version');
  const second = await deploy(configPath, dist, options);
  const transport = deployTransport({ type: 'local', root: storage });
  let fail = true;
  const remote = { ...transport, writeMutable: async (path, bytes) => {
    await transport.writeMutable(path, bytes);
    if (fail) { fail = false; throw new Error('injected rollback interruption'); }
  } };
  await assert.rejects(rollback(configPath, first.appId, { apply: true, remote }), /prior entry restored/);
  assert.equal(await readFile(join(storage, 'vitrina/index.html'), 'utf8'), bootstrapFor(second.appId).toString());
});
