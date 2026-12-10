import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { checkConfig, resolveRuntimeConfig, fileURL } from '../src/core.mjs';
import { readInstallation } from '../src/node-tools.mjs';
import { loadCatalog } from '../src/catalog.mjs';

const raw = JSON.parse(await readFile('examples/demo/config.json', 'utf8'));
delete raw.site.url;
raw.site.basePath = '/vitrina/';
raw.libraryUrl = '/family/';
raw.directorySources = [{ id: 'files', type: 'json', url: '../family/files.json' }];
raw.inventory = 'files';
raw.descriptionSources = [];

test('one config resolves to either browser hostname and encodes media paths once', async () => {
  checkConfig(raw);
  for (const host of ['https://one.example', 'https://other.example']) {
    const configURL = host + '/vitrina/config.json';
    const resolved = resolveRuntimeConfig(raw, configURL);
    assert.equal(resolved.libraryUrl, host + '/family/');
    assert.equal(resolved.site.url, host + '/vitrina/index.html');
    assert.equal(fileURL('/photos/árvíz 100%.jpg', resolved.libraryUrl), host + '/family/photos/%C3%A1rv%C3%ADz%20100%25.jpg');
    const catalog = await loadCatalog(resolved, configURL, { fetcher: async url => {
      assert.equal(url, host + '/family/files.json');
      return new Response(JSON.stringify({ version: 1, basePath: '/', files: [{ path: 'a.mp4' }] }));
    } });
    assert.deepEqual(catalog.items.map(item => item.path), ['/a.mp4']);
  }
});

test('offline CLI requires an explicit fetch origin for host-neutral config', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vitrina-host-'));
  const path = join(dir, 'config.json');
  await writeFile(path, JSON.stringify(raw));
  await assert.rejects(readInstallation(path), /--base-url/);
  const installation = await readInstallation(path, undefined, 'https://fetch.example/');
  assert.equal(installation.configURL, 'https://fetch.example/vitrina/config.json');
  assert.equal(installation.config.libraryUrl, 'https://fetch.example/family/');
});

test('rejects protocol-relative, escaping and non-HTTP library roots', () => {
  for (const libraryUrl of ['//evil.example/', '/../escape/', 'file:///private/'])
    assert.throws(() => checkConfig({ ...raw, libraryUrl }));
});

test('a deliberately external media origin is not rewritten', () => {
  const resolved = resolveRuntimeConfig({ ...raw, libraryUrl: 'https://external.example/media/' }, 'https://alias.example/vitrina/config.json');
  assert.equal(fileURL('/clip 100%.mp4', resolved.libraryUrl), 'https://external.example/media/clip%20100%25.mp4');
});
