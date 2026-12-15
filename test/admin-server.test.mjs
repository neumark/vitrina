import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { resolveAdminRevision, startAdminServer } from '../src/admin-server.mjs';
import { connectFixture } from '../scripts/admin-companion-fixture.mjs';

// The protocol's own refusals (replay, stage, Origin, credentials, attach order) are
// tested in @immediately-run/cli/companion; this test covers Vitrina's rules on top.
test('installer offers only approved methods and requires service confirmation of the latest preview', async t => {
  const root = await mkdtemp(join(tmpdir(), 'vitrina-admin-'));
  const instance = join(root, 'instance');
  let confirmations = 0;
  const session = await startAdminServer({
    directory: instance, mode: 'install', revision: 'a'.repeat(40),
    confirmEffect: async effect => {
      confirmations++;
      assert.equal(effect.operation, 'install');
      assert.equal(effect.config.site.name, 'Renamed');
      return false;
    },
  });
  t.after(async () => { await session.close(); await rm(root, { force: true, recursive: true }); });
  assert.match(session.launchUrl, new RegExp(`^https://immediately\\.run/present/github/neumark/vitrina/${'a'.repeat(40)}/bundle/admin/#ir-companion=`));
  const fixture = await connectFixture(session, { attach: false,
    methods: ['vitrina.status', 'vitrina.plan-install', 'vitrina.install'] });
  assert.equal((await fixture.invoke('vitrina.status', {})).code, 'forbidden');
  assert.equal((await fixture.attachConnection()).ok, true);
  assert.equal((await fixture.invoke('vitrina.status', {})).ok, true);
  assert.equal((await fixture.invoke('vitrina.deploy', null)).code, 'forbidden');
  assert.equal((await fixture.invoke('vitrina.plan-install', null)).code, 'invalid-params');
  const settings = { name: 'Test library', appPath: '/vitrina/', libraryPath: '/', viewerTag: 'v1.0.0', viewerSha256: 'a'.repeat(64) };
  const first = (await fixture.invoke('vitrina.plan-install', settings)).data;
  const second = (await fixture.invoke('vitrina.plan-install', { ...settings, name: 'Renamed' })).data;
  assert.notEqual(first.approval, second.approval);
  assert.equal((await fixture.invoke('vitrina.install', { approval: first.approval })).code, 'forbidden');
  assert.equal(confirmations, 0);
  assert.equal((await fixture.invoke('vitrina.install', { approval: second.approval })).code, 'cancelled');
  assert.equal((await fixture.invoke('vitrina.install', { approval: second.approval })).code, 'forbidden');
  assert.equal(confirmations, 1);
  assert.equal((await fixture.disconnect()).ok, true);
  assert.equal((await fixture.invoke('vitrina.status', {})).code, 'forbidden');
  await assert.rejects(stat(instance), { code: 'ENOENT' });
});

test('a read-only admin offers only the read methods, and the local host is supported', async t => {
  const root = await mkdtemp(join(tmpdir(), 'vitrina-admin-'));
  const session = await startAdminServer({
    directory: root, mode: 'admin', revision: 'b'.repeat(40), readOnly: true, host: 'https://local.immediately.run/',
  });
  t.after(async () => { await session.close(); await rm(root, { force: true, recursive: true }); });
  assert.ok(session.launchUrl.startsWith('https://local.immediately.run/present/github/neumark/vitrina/'));
  const fixture = await connectFixture(session);
  assert.deepEqual(fixture.descriptor.methods.map(({ method }) => method).sort(),
    ['vitrina.check-inventory', 'vitrina.check-sources', 'vitrina.index-status', 'vitrina.status']);
  await assert.rejects(startAdminServer({ directory: root, mode: 'admin', revision: 'b'.repeat(40), host: 'https://example.com' }),
    /Use https:\/\/immediately\.run or https:\/\/local\.immediately\.run/);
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
