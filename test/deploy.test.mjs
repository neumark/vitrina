import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildSuggestions } from '../src/suggestions.mjs';
import { planDeploy, deploy } from '../src/deploy.mjs';

const schemaNames = ['catalog-pointer', 'catalog', 'config', 'descriptions', 'directory', 'metadata', 'snapshot'].map(name => `schemas/${name}.schema.json`);
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'vitrina-deploy-'));
  const storage = join(root, 'storage'), dist = join(root, 'dist'), data = join(dist, 'data/releases/data-1');
  await mkdir(storage); await mkdir(data, { recursive: true }); await mkdir(join(dist, 'schemas'));
  const config = {
    version: 1, site: { name: 'Family', basePath: '/vitrina/' }, libraryUrl: '/',
    directorySources: [{ id: 'files', type: 'json', url: '../files.json' }], inventory: 'files',
    display: { title: 'title', tags: 'tags' }, operator: { storage: { type: 'local', root: 'storage' } },
  };
  await writeFile(join(root, 'config.json'), JSON.stringify(config));
  const { operator, ...publicConfig } = config;
  await writeFile(join(dist, 'config.json'), JSON.stringify({ ...publicConfig, catalogUrl: '/vitrina/data/current.json' }));
  for (const name of ['app.js', 'fulltext-worker.js', 'sqlite3.wasm', 'sqlite3.LICENSE.md', 'style.css', 'index.html'])
    await writeFile(join(dist, name), `synthetic ${name}`);
  for (const name of schemaNames) await writeFile(join(dist, name), '{}');
  const catalog = { version: 1, builtAt: '2026-12-10T00:00:00Z', diagnostics: [], sources: [], items: [{ path: '/bare.mp4', metadata: {}, provenance: {} }] };
  const suggestions = await buildSuggestions(catalog, config);
  await writeFile(join(data, 'catalog.json'), JSON.stringify(catalog));
  await writeFile(join(data, 'suggestions.json'), JSON.stringify(suggestions));
  await writeFile(join(data, 'browse.json'), JSON.stringify({ version: 1, catalogHash: suggestions.catalogHash, folders: [] }));
  await writeFile(join(dist, 'data/current.json'), JSON.stringify({ version: 1, catalogUrl: 'releases/data-1/catalog.json', suggestionsUrl: 'releases/data-1/suggestions.json', browseUrl: 'releases/data-1/browse.json' }));
  await mkdir(join(storage, 'vitrina/data'), { recursive: true });
  await writeFile(join(storage, 'vitrina/data/current.json'), 'previous live pointer');
  await writeFile(join(storage, 'video.mp4'), 'contributor media');
  return { root, storage, dist, config };
}

test('dry-run lists exact immutable app/data assets without changing the live pointer', async () => {
  const { root, storage, dist } = await fixture();
  const plan = await planDeploy(join(root, 'config.json'), dist);
  assert.equal(plan.entries.length, 17);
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
  assert.equal(first.staged.length, 17);
  assert.equal((await deploy(join(root, 'config.json'), dist, { apply: true })).staged.length, 0);
  assert.equal(await readFile(join(storage, 'video.mp4'), 'utf8'), 'contributor media');
  assert.equal(await readFile(join(storage, 'vitrina/data/current.json'), 'utf8'), 'previous live pointer');
  const path = join(storage, first.staged[0].slice(1));
  await writeFile(path, 'different');
  await assert.rejects(deploy(join(root, 'config.json'), dist), /Immutable remote release conflict/);
});

test('failed staging preserves previous pointer and unrelated media', async () => {
  const { root, storage, dist } = await fixture();
  const remoteFiles = new Map(), writes = [];
  const remote = { read: async path => remoteFiles.get(path) ?? null, writeImmutable: async (path, file) => {
    if (writes.length === 2) throw new Error('transfer interrupted');
    writes.push(path); remoteFiles.set(path, await readFile(file));
  } };
  await assert.rejects(deploy(join(root, 'config.json'), dist, { remote, apply: true }), /transfer interrupted/);
  assert.equal(writes.length, 2);
  assert.equal(await readFile(join(storage, 'vitrina/data/current.json'), 'utf8'), 'previous live pointer');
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
