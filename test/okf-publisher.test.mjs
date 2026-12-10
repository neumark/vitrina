import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { planOKF, applyOKF } from '../src/okf-publisher.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'vitrina-okf-publish-'));
  await mkdir(join(root, 'library/family'), { recursive: true });
  await mkdir(join(root, '.vitrina'));
  const previous = '---\nokf_version: "0.3"\n---\n# Family\n';
  await writeFile(join(root, 'library/index.md'), previous + '\n- [Family](family/)\n');
  await writeFile(join(root, 'library/family/index.md'), '# Family\n\n- [Clip](clip.mp4.md)\n');
  await writeFile(join(root, 'library/family/clip.mp4.md'), '---\ntype: Video\nresource: clip.mp4\n---\n');
  await writeFile(join(root, '.vitrina/okf-baseline.json'), JSON.stringify({ '/index.md': hash(previous) }));
  const files = new Map([['/index.md', Buffer.from(previous)]]), writes = [];
  const remote = { read: async path => files.get(path) ?? null, writeMutable: async (path, bytes) => { files.set(path, Buffer.from(bytes)); writes.push(path); } };
  const names = ['library/index.md', 'library/family/index.md', 'library/family/clip.mp4.md'];
  return { root, remote, files, writes, names };
}

test('only tracked Markdown publishes concept then leaf then root and retries unchanged', async () => {
  const { root, remote, files, writes, names } = await fixture();
  const plan = await planOKF(root, remote, names);
  assert.deepEqual(plan.changes.map(change => change.path), ['/family/clip.mp4.md', '/family/index.md', '/index.md']);
  assert.equal(writes.length, 0);
  assert.deepEqual((await applyOKF(root, remote, names)).published, plan.changes.map(change => change.path));
  assert.deepEqual(writes, plan.changes.map(change => change.path));
  assert.deepEqual((await applyOKF(root, remote, names)).published, []);
  files.set('/index.md', Buffer.from('remote-only edit'));
  await assert.rejects(applyOKF(root, remote, names), /drift/);
});

test('partial transfer records verified leaf and completes without overwrite on retry', async () => {
  const { root, remote, files, names } = await fixture();
  let fail = true;
  const flaky = { read: remote.read, writeMutable: async (path, bytes) => {
    if (path === '/family/index.md' && fail) { fail = false; throw new Error('injected interruption'); }
    files.set(path, Buffer.from(bytes));
  } };
  await assert.rejects(applyOKF(root, flaky, names), /injected interruption/);
  assert.ok(JSON.parse(await readFile(join(root, '.vitrina/okf-baseline.json'), 'utf8'))['/family/clip.mp4.md']);
  assert.deepEqual((await applyOKF(root, flaky, names)).published, ['/family/index.md', '/index.md']);
});
