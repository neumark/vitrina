import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadOperatorConfig } from '../src/operator.mjs';

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'vitrina-operator-'));
  const config = {
    version: 1, site: { name: 'Family', basePath: '/vitrina/' }, libraryUrl: '/',
    directorySources: [{ id: 'files', type: 'json', url: '../files.json' }], inventory: 'files',
    operator: { storage: { type: 'rsync', remote: 'storagebox:family', sshPort: 23 }, organization: { roots: ['family-history'], maxDepth: 3 } },
  };
  await writeFile(join(root, 'config.json'), JSON.stringify(config));
  await mkdir(join(root, '.vitrina'));
  return root;
}

test('default is portable; ignored override replaces transport but cannot change organization policy', async () => {
  const root = await fixture(), path = join(root, 'config.json');
  const base = await loadOperatorConfig(path);
  assert.equal(base.config.operator.storage.type, 'rsync');
  await writeFile(join(root, '.vitrina/operator.json'), JSON.stringify({ storage: { type: 'local', root: '/Volumes/synthetic-mount' } }));
  const updated = await loadOperatorConfig(path);
  assert.equal(updated.config.operator.storage.root, '/Volumes/synthetic-mount');
  assert.deepEqual(updated.config.operator.organization.roots, ['family-history']);
  await writeFile(join(root, '.vitrina/operator.json'), JSON.stringify({ organization: { roots: ['unreviewed'] } }));
  await assert.rejects(loadOperatorConfig(path), /only storage and agentHarness/);
});

test('rejects symlinked and missing explicit operator overrides', async () => {
  const root = await fixture(), path = join(root, 'config.json');
  await writeFile(join(root, 'private.json'), JSON.stringify({ storage: { type: 'local', root: '/outside' } }));
  await symlink(join(root, 'private.json'), join(root, '.vitrina/operator.json'));
  await assert.rejects(loadOperatorConfig(path), /Unsafe operator override/);
  await assert.rejects(loadOperatorConfig(path, join(root, 'missing.json')), /ENOENT/);
  await assert.rejects(loadOperatorConfig(path, join(root, '.env')), /JSON file/);
});
