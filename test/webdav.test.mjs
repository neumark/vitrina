import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { webdavTransport } from '../src/webdav.mjs';
import { physicalInventory } from '../src/indexer.mjs';

const storage = { type: 'webdav', url: 'https://test-sub1.your-storagebox.de/library/' };
async function instance(t) {
  const root = await mkdtemp(join(tmpdir(), 'vitrina-dav-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, '.env'), 'VITRINA_STORAGEBOX_USER=test-sub1\nVITRINA_STORAGEBOX_PASSWORD=fixture\n');
  return root;
}

test('WebDAV pins inventory to the subaccount and ignores external links', async t => {
  const root = await instance(t);
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, storage.url);
    assert.equal(options.redirect, 'error');
    assert.match(options.headers.get('authorization'), /^Basic /);
    return new Response('<title>Index of /library/</title><a href="a%20b.wav"></a><a href="https://other.invalid/x/"></a>');
  });
  await assert.rejects(webdavTransport({ url: 'https://other.your-storagebox.de/' }, root), /matching/);
  assert.deepEqual(await physicalInventory({ operator: { storage } }, root), ['/a b.wav']);
  assert.equal(fetch.mock.callCount(), 1);
});

test('WebDAV handles existing collections and cleans up only its staged file on a MOVE conflict', async t => {
  const remote = await webdavTransport(storage, await instance(t));
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, { method, headers }) => {
    calls.push({ method, url, headers });
    return new Response(null, { status: { MKCOL: 405, PUT: 201, MOVE: 412, DELETE: 204 }[method] });
  });
  await assert.rejects(remote.writeImmutable('/notes/a %23.md', Buffer.from('ok')), /HTTP 412/);
  assert.deepEqual(calls.map(c => c.method), ['MKCOL', 'PUT', 'MOVE', 'DELETE']);
  assert.equal(calls[0].url, storage.url + 'notes/');
  assert.equal(calls[2].headers.get('destination'), storage.url + 'notes/a%20%2523.md');
  assert.equal(calls[2].headers.get('overwrite'), 'F');
  assert.match(calls[1].url, /\.uploading$/);
  assert.equal(calls[3].url, calls[1].url);
});
