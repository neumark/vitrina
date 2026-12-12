import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { installSkills } from '../src/install-skills.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'vitrina-skills-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  execFileSync('git', ['init', '-q'], { cwd: root });
  await writeFile(join(root, '.gitignore'), '.vitrina/\n');
  return { root, configPath: join(root, 'config.json') };
}
test('skill installation preflights every path, preserves modifications and leaves dry runs unwritten', async t => {
  const { root, configPath } = await fixture(t);
  const preview = await installSkills({ configPath, dryRun: true });
  assert.ok(preview.actions.every(item => item.action === 'create'));
  await assert.rejects(readFile(join(root, preview.manifest)), { code: 'ENOENT' });
  const original = await installSkills({ configPath });
  const edited = join(root, original.actions[0].path), sibling = join(root, original.actions[1].path);
  const manifest = await readFile(join(root, original.manifest));
  const siblingBytes = await readFile(sibling);
  await writeFile(edited, 'Custom skill');
  await assert.rejects(installSkills({ configPath }), /Skill conflict/);
  assert.equal(await readFile(edited, 'utf8'), 'Custom skill');
  assert.deepEqual(await readFile(join(root, original.manifest)), manifest);
  assert.deepEqual(await readFile(sibling), siblingBytes);
  await rm(edited);
  await symlink(sibling, edited);
  await assert.rejects(installSkills({ configPath }), /Unsafe skill installation path/);
});

test('a pending install is recovered only with matching planned digests and writes the manifest last', async t => {
  const { root, configPath } = await fixture(t);
  const installed = await installSkills({ configPath });
  const manifestPath = join(root, installed.manifest), bytes = await readFile(manifestPath);
  const before = Object.fromEntries(installed.actions.map(({ path }) => [path, null]));
  await rm(manifestPath);
  await rm(join(root, installed.actions[2].path));
  await writeFile(join(root, '.vitrina/skills-pending.json'), JSON.stringify({ installed: null, next: digest(bytes), before }));
  assert.deepEqual((await installSkills({ configPath })).actions.map(({ action }) => action), ['unchanged', 'unchanged', 'create']);
  assert.deepEqual(await readFile(manifestPath), bytes);
  await assert.rejects(readFile(join(root, '.vitrina/skills-pending.json')), { code: 'ENOENT' });
  const old = JSON.parse(bytes.toString());
  old.templateVersion = '0.0.1';
  old.files[installed.actions[0].path] = digest('older template');
  old.files['.agents/skills/obsolete/SKILL.md'] = digest('obsolete');
  await writeFile(manifestPath, JSON.stringify(old));
  await writeFile(join(root, installed.actions[0].path), 'older template');
  await mkdir(join(root, '.agents/skills/obsolete'));
  await writeFile(join(root, '.agents/skills/obsolete/SKILL.md'), 'obsolete');
  assert.deepEqual((await installSkills({ configPath })).actions.map(({ action }) => action), ['update', 'unchanged', 'unchanged', 'obsolete']);
  assert.equal(await readFile(join(root, '.agents/skills/obsolete/SKILL.md'), 'utf8'), 'obsolete');
});
