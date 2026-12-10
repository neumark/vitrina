import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { planUpload, applyUpload, destination } from '../src/upload.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'vitrina-upload-'));
  const storage = join(dir, 'storage');
  await mkdir(storage);
  const config = JSON.parse(await readFile(join(root, 'examples/demo/config.json'), 'utf8'));
  config.operator = { storage: { type: 'local', root: 'storage' }, organization: { roots: ['family-events'], maxDepth: 2 } };
  await writeFile(join(dir, 'config.json'), JSON.stringify(config));
  const file = join(dir, 'hello world.mp4'), transcript = join(dir, 'transcript.txt');
  await writeFile(file, 'synthetic video');
  await writeFile(transcript, '00:01 Hello family\n');
  const proposal = join(dir, 'proposal.json');
  await writeFile(proposal, JSON.stringify({ file, transcript, metadata: { title: 'Family greeting', tags: ['Family'] } }));
  return { dir, storage, config, file, transcript, proposal };
}

test('upload dry run maps exact media and local OKF paths without writing', async () => {
  const { dir, storage, proposal, config } = await fixture();
  const plan = await planUpload({ configPath: join(dir, 'config.json'), proposalPath: proposal, directory: '/family-events/reunion' });
  assert.equal(plan.path, '/family-events/reunion/hello world.mp4');
  assert.deepEqual(plan.edits.map(e => e.path), [plan.path + '.md', '/family-events/reunion/index.md', '/family-events/index.md', '/index.md']);
  await assert.rejects(readFile(join(storage, 'family-events/reunion/hello world.mp4')));
  await assert.rejects(readFile(join(dir, 'library/index.md')));
  for (const path of ['/../private', '/vitrina', '/family-events/..', '/.hidden', '/videos/2026', '/family-events/a/b'])
    assert.throws(() => destination(plan.source, path, config));
});

test('apply preserves supplied transcript, is repeatable and refuses conflicting media', async () => {
  const { dir, storage, file, proposal } = await fixture();
  const input = { configPath: join(dir, 'config.json'), proposalPath: proposal, directory: '/family-events/reunion' };
  const first = await applyUpload(input);
  assert.equal(first.metadataPublished, false);
  assert.equal(await readFile(join(storage, 'family-events/reunion/hello world.mp4'), 'utf8'), 'synthetic video');
  assert.deepEqual(await readdir(join(storage, 'family-events/reunion')), ['hello world.mp4']);
  const note = join(dir, 'library/family-events/reunion/hello world.mp4.md');
  assert.match(await readFile(note, 'utf8'), /## Transcript\n\n00:01 Hello family/);
  const again = await applyUpload(input);
  assert.deepEqual(again.localNotes, []);
  await writeFile(join(storage, 'family-events/reunion/hello world.mp4'), 'other media');
  await assert.rejects(applyUpload(input), /Existing media differs/);
  assert.equal(await readFile(file, 'utf8'), 'synthetic video');
});

test('refuses divergent handwritten concepts before media transfer', async () => {
  const { dir, storage, proposal } = await fixture();
  const path = join(dir, 'library/family-events/reunion');
  await mkdir(path, { recursive: true });
  await writeFile(join(path, 'hello world.mp4.md'), 'handwritten note without frontmatter');
  const input = { configPath: join(dir, 'config.json'), proposalPath: proposal, directory: '/family-events/reunion' };
  await assert.rejects(applyUpload(input), /manual frontmatter reconciliation/);
  await assert.rejects(readFile(join(storage, 'family-events/reunion/hello world.mp4')));
});
