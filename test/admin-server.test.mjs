import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { resolveAdminRevision, startAdminServer } from '../src/admin-server.mjs';

test('admin session requires the mediator, bearer and latest explicit install approval', async t => {
  const root = await mkdtemp(join(tmpdir(), 'vitrina-admin-'));
  const instance = join(root, 'instance');
  const session = await startAdminServer({ directory: instance, mode: 'install' });
  t.after(async () => { await session.close(); await rm(root, { force: true, recursive: true }); });
  const post = (operation, input, overrides) => fetch(session.endpoint + '/vitrina/v1/admin', {
    method: 'POST', headers: {
      Origin: 'https://immediately-run-devbridge.web.app', Authorization: `Bearer ${session.token}`,
      'Content-Type': 'application/json', ...overrides,
    }, body: JSON.stringify({ version: 1, operation, input }),
  });
  assert.equal((await post('status', {}, { Authorization: 'Bearer invalid' })).status, 401);
  assert.equal((await post('status', {}, { Origin: 'https://immediately.run' })).status, 403);
  assert.equal((await post('status')).status, 200);
  assert.equal((await post('deploy')).status, 400);
  const settings = { name: 'Test library', appPath: '/vitrina/', libraryPath: '/', viewerTag: 'v1.0.0', viewerSha256: 'a'.repeat(64) };
  const first = await (await post('plan-install', settings)).json();
  const second = await (await post('plan-install', { ...settings, name: 'Renamed' })).json();
  assert.notEqual(first.approval, second.approval);
  assert.equal((await post('install', { approval: first.approval })).status, 400);
  await assert.rejects(stat(instance), { code: 'ENOENT' });
});

test('the published package version resolves an exact Git commit for its admin bundle', async () => {
  const gitHead = 'a'.repeat(40);
  assert.equal(await resolveAdminRevision('1.0.0', async url => {
    assert.match(url, /@neumark%2fvitrina\/1\.0\.0$/);
    return Response.json({ name: '@neumark/vitrina', version: '1.0.0', gitHead });
  }), gitHead);
  await assert.rejects(resolveAdminRevision('1.0.0', async () =>
    Response.json({ name: '@neumark/vitrina', version: 'latest', gitHead: 'main' })), /usable admin bundle pin/);
});
