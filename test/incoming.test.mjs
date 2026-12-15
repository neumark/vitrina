import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { validateBatch, children, boundedText } from '../src/incoming.mjs';
import { processIncoming } from '../src/process-incoming.mjs';
import { buildInstallation } from '../src/build.mjs';
import { physicalInventory } from '../src/indexer.mjs';
import { checkConfig } from '../src/core.mjs';
import { selection, submit } from '../web/transfer.mjs';
import { convert, fileDigest } from '../src/prepare-media.mjs';

const bytes = await readFile('examples/demo/welcome.wav');
const sha = (data) => createHash('sha256').update(data).digest('hex');
const base = {
  version: 1,
  site: { name: 'Test', basePath: '/vitrina/' },
  libraryUrl: '/',
  directorySources: [{ type: 'apache', id: 'storage', url: '/' }],
  inventory: 'storage',
  uploads: true,
  operator: { storage: { type: 'local', root: 'storage' } },
};

test('reject obsolete live and snapshot sources at validation', () => {
  for (const [type, field] of [
    ['docs', 'descriptionSources'],
    ['sheet', 'directorySources'],
  ])
    for (const load of ['live', 'snapshot'])
      assert.throws(
        () => checkConfig({ ...base, [field]: [{ id: 'old', type, load }] }),
        /committed OKF Markdown/,
      );
});
test('queue paths, counts, sizes and directory listing boundaries', () => {
  const id = randomUUID();
  const valid = { path: 'Family/100% á.wav', bytes: 12, sha256: sha(bytes) };
  const validate = (files) => validateBatch({ version: 1, batchId: id, files }, id);
  validate([valid]);
  for (const path of [
    '../test.wav',
    '/root.jpg',
    'a\\b.jpg',
    'incoming/photo.jpg',
    '.env',
    'a/.git/x.wav',
    'foo.html',
    'tree/index.md',
  ])
    assert.throws(() => validate([{ ...valid, path }]));
  for (const files of [
    [valid, { ...valid, path: valid.path.toUpperCase() }],
    [{ ...valid, sha256: 'bad' }],
    [{ ...valid, bytes: 2 ** 35 }],
    Array(1001).fill(valid),
  ])
    assert.throws(() => validate(files));
  assert.throws(() => children('<title>Sign in</title>', 'https://test.invalid/'));
  assert.throws(() => children('<html><title>Index of /</title><a', 'https://test.invalid/'));
  const links = ['../', 'child/', 'file%25.wav', 'nested/a.wav', 'https://bad.invalid/x.jpg', '?sort=1'];
  assert.deepEqual(
    children(
      '<title>Index of /</title>' + links.map((h) => `<a href="${h}">x</a>`).join(''),
      'https://test.invalid/',
    ),
    ['child/', 'file%.wav'],
  );
});

test('browser retries uncertain readiness without submitting a second batch', async (t) => {
  await assert.rejects(boundedText(new Response('too large'), 4), /limit/);
  const origin = 'https://test.invalid';
  Object.defineProperty(globalThis, 'location', { value: { origin }, configurable: true });
  t.after(() => delete globalThis.location);
  const audio = new File([bytes], 'a.wav');
  assert.throws(() => selection([audio, audio]));
  const queue = origin + '/incoming/';
  const run = (batch, url = queue, signal = new AbortController().signal) => submit(url, batch, signal, () => {});
  const objects = new Map();
  let fault = 403;
  t.mock.method(globalThis, 'fetch', async (url, { method = 'GET', headers, body, redirect }) => {
    assert.equal(redirect, 'error');
    if (fault) return new Response(null, { status: fault });
    if (method === 'GET') return new Response(objects.get(url), { status: objects.has(url) ? 200 : 404 });
    if (method === 'PUT') {
      assert.equal(headers['If-None-Match'], '*');
      objects.set(url, body);
    } else if (method === 'MOVE') {
      assert.equal(headers.Overwrite, 'F');
      assert.ok(!objects.has(headers.Destination));
      objects.set(headers.Destination, objects.get(url));
      objects.delete(url);
      if (headers.Destination.endsWith('ready.json')) throw new Error('dropped response');
    }
    return new Response(null, { status: 201 });
  });
  const batch = selection([audio]);
  await assert.rejects(run(batch, 'https://other.invalid/'), /same-origin/);
  await assert.rejects(run(batch), /denied/);
  fault = 507;
  await assert.rejects(run(batch), /full/);
  fault = 0;
  await assert.rejects(run(batch, queue, AbortSignal.abort()), /abort/i);
  await run(batch);
  await run(batch);
  const markers = [...objects.keys()].filter((k) => k.endsWith('/ready.json'));
  assert.equal(markers.length, 1);
  assert.equal(JSON.parse(objects.get(markers[0])).files[0].sha256, sha(bytes));
});

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'incoming-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const configPath = join(root, 'config.json'),
    storage = join(root, 'storage');
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const id = randomUUID(),
    batch = join(storage, 'Trip/incoming', id);
  const path = 'Spring 100%/tone.wav',
    file = join(batch, 'files', path + '.bin');
  await mkdir(join(batch, 'files/Spring 100%'), { recursive: true });
  await writeFile(file, bytes);
  const manifest = { version: 1, batchId: id, files: [{ path, bytes: bytes.length, sha256: sha(bytes) }] };
  await writeFile(join(batch, 'ready.json'), JSON.stringify(manifest));
  await writeFile(join(batch, 'status.json'), JSON.stringify({ state: 'published' }));
  await writeFile(configPath, JSON.stringify(base));
  await mkdir(join(root, 'library'));
  await writeFile(join(root, 'library/index.md'), '# Handwritten\n');
  git('init', '-q');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'Test');
  git('add', 'library');
  git('commit', '-qm', 'notes');
  return {
    root,
    git,
    storage,
    batch,
    file,
    configPath,
    manifest,
    run: (options) => processIncoming({ configPath, apply: true, ...options }),
  };
}

test('preflight locates nested queues and ignores unready or unsafe payloads', async (t) => {
  const { root, storage, batch, file, run } = await fixture(t);
  await mkdir(join(storage, 'incoming', randomUUID()), { recursive: true });
  await writeFile(join(storage, 'incoming/loose.wav'), bytes);
  await mkdir(join(storage, 'incoming-more'));
  await writeFile(join(storage, 'incoming-more/media.wav'), bytes);
  const scan = await run({ apply: false });
  assert.equal(scan.jobs.length, 1);
  assert.equal(scan.partial.length, 1);
  assert.deepEqual(scan.unmanaged, ['/incoming/loose.wav']);
  assert.deepEqual(await physicalInventory(base, root), ['/incoming-more/media.wav']);
  await writeFile(join(batch, 'files/unexpected'), bytes);
  assert.match((await run()).results[0].error, /Unexpected/);
  await rm(join(batch, 'files/unexpected'));
  await writeFile(file, 'invalid');
  assert.match((await run()).results[0].error, /changed/);
  await rm(file);
  await symlink(join(root, 'config.json'), file);
  assert.match((await run()).results[0].error, /Unsafe/);
});

test('review-bound publication resumes each interrupted boundary once', async (t) => {
  const { root, storage, batch, run, configPath, git } = await fixture(t);
  await buildInstallation({ configPath, out: join(root, 'dist') });
  const prepared = (await run()).results[0];
  assert.equal(prepared.state, 'awaiting review', prepared.error);
  const options = { activate: true, review: prepared.review };
  for (const stage of ['transfer', 'commit', 'index', 'activation', 'cleanup']) {
    const result = await run({
      ...options,
      checkpoint: async (name) => {
        if (name === stage) {
          await assert.rejects(run(), /locked/);
          throw new Error('interrupt ' + name);
        }
      },
    });
    assert.equal(result.results[0].error, 'interrupt ' + stage);
  }
  const result = (await run(options)).results[0];
  assert.equal(result.state, 'published', result.error);
  assert.equal(git('rev-list', '--count', 'HEAD'), '2');
  assert.equal((await readdir(join(storage, 'vitrina/releases'))).length, 1);
  assert.match(await readFile(join(root, 'library/index.md'), 'utf8'), /Handwritten/);
  assert.equal(sha(await readFile(join(storage, 'Trip/Spring 100%/tone.wav'))), sha(bytes));
  assert.equal(JSON.parse(await readFile(join(batch, 'status.json'))).state, 'published');
});

test(
  'MOV and HEIC preparation preserves originals and verifies actual output',
  { skip: !process.env.VITRINA_MEDIA_TEST },
  async (t) => {
    const { root, manifest, batch, run } = await fixture(t);
    const mov = join(root, 'a.mov'),
      heic = join(root, 'a.heic');
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:size=64x64:duration=1', mov]);
    execFileSync('magick', ['-size', '64x64', 'xc:blue', heic]);
    for (const [input, output] of [
      [mov, 'a.mp4'],
      [heic, 'a.jpg'],
    ]) {
      const before = await fileDigest(input);
      const result = await convert(input, input, join(root, output));
      assert.equal(await fileDigest(input), before);
      assert.notEqual(await fileDigest(result), before);
      await assert.rejects(convert(input, input, join(root, output)), /EEXIST/);
      const path = 'Spring 100%/' + input.split('/').pop();
      const data = await readFile(input);
      await writeFile(join(batch, 'files', path + '.bin'), data);
      manifest.files.push({ path, bytes: data.length, sha256: sha(data) });
    }
    await writeFile(join(batch, 'ready.json'), JSON.stringify(manifest));
    const [job] = (await run()).results;
    assert.equal(job.state, 'awaiting review', job.error);
    const receipt = JSON.parse(await readFile(job.receipt));
    const names = receipt.notes.map(([name]) => name);
    for (const name of ['tone.wav', 'a.jpg', 'a.mp4'])
      assert.ok(names.includes('/Trip/Spring 100%/' + name + '.md'));
    assert.ok(names.includes('/Trip/index.md'));
    await buildInstallation({ configPath: join(root, 'config.json'), out: join(root, 'dist') });
    const published = (await run({ automatic: true })).results[0];
    assert.equal(published.state, 'published', published.error);
    for (const [source, output] of [['a.mov', 'a.mp4'], ['a.heic', 'a.jpg']]) {
      await assert.rejects(readFile(join(batch, 'files/Spring 100%', source + '.bin')), { code: 'ENOENT' });
      const path = join(root, 'storage/Trip/Spring 100%', output);
      assert.ok((await readFile(path)).length);
      assert.match(await readFile(path + '.md', 'utf8'), /resource:/);
    }
  },
);

test('process-incoming publishes loose and browser files once and leaves partials alone', async (t) => {
  const { root, storage, configPath, git, file } = await fixture(t);
  await buildInstallation({ configPath, out: join(root, 'dist') });
  await mkdir(join(storage, 'incoming/Folder'), { recursive: true });
  const loose = join(storage, 'incoming/Folder/music.wav');
  await writeFile(loose, bytes);
  await writeFile(loose + '.uploading', 'partial');
  const cli = (...args) => JSON.parse(execFileSync(process.execPath, [
    fileURLToPath(new URL('../bin/vitrina.mjs', import.meta.url)), 'process-incoming', ...args,
  ], { cwd: root, encoding: 'utf8' }));
  assert.equal(cli('--dry-run').loose[0].path, 'Folder/music.wav');
  assert.equal(git('rev-list', '--count', 'HEAD'), '1');
  assert.deepEqual(cli().results.map(job => job.state), ['published', 'published']);
  for (const input of [loose, file]) await assert.rejects(readFile(input), { code: 'ENOENT' });
  assert.equal(await readFile(loose + '.uploading', 'utf8'), 'partial');
  for (const path of ['Folder/music.wav', 'Trip/Spring 100%/tone.wav']) {
    assert.deepEqual(await readFile(join(storage, path)), bytes);
    assert.deepEqual(await readFile(join(storage, path + '.md')), await readFile(join(root, 'library', path + '.md')));
  }
  cli();
  assert.equal(git('rev-list', '--count', 'HEAD'), '3');
});

test('real rsync processes loose uploads through a disposable SSH stand-in',
  { skip: !process.env.VITRINA_RSYNC_TEST }, async t => {
    const { root, storage, configPath, batch } = await fixture(t);
    await rm(batch, { recursive: true });
    const name = "Summer's day 100%.wav";
    await writeFile(join(storage, 'Trip/incoming', name), bytes);
    await writeFile(configPath, JSON.stringify({ ...base, operator: {
      storage: { type: 'rsync', remote: 'fixture:storage', sshPort: 23 },
    } }));
    await buildInstallation({ configPath, out: join(root, 'dist') });
    await writeFile(join(root, 'ssh'), `#!/bin/sh
while [ "$#" -gt 0 ] && [ "$1" != fixture ]; do shift; done
shift || exit 1
exec sh -c "$*"
`, { mode: 0o700 });
    execFileSync(process.execPath, [
      fileURLToPath(new URL('../bin/vitrina.mjs', import.meta.url)), 'process-incoming',
    ], { cwd: root, env: { ...process.env, PATH: root + ':' + process.env.PATH } });
    assert.deepEqual(await readFile(join(storage, 'Trip', name)), bytes);
    assert.deepEqual(await readdir(join(storage, 'Trip/incoming')), []);
    assert.match(await readFile(join(storage, 'Trip', name + '.md'), 'utf8'), /resource:/);
  });

test('automatic cleanup refuses a replaced input after activation', async (t) => {
  const { root, configPath, file, run } = await fixture(t);
  await buildInstallation({ configPath, out: join(root, 'dist') });
  const result = await run({ automatic: true, checkpoint: async stage => {
    if (stage === 'activation') await writeFile(file, 'changed');
  } });
  assert.match(result.results[0].error, /Payload changed/);
  assert.equal(await readFile(file, 'utf8'), 'changed');
  await writeFile(file, bytes);
  assert.equal((await run({ automatic: true })).results[0].state, 'published');
  await assert.rejects(readFile(file), { code: 'ENOENT' });
});

test('processing pauses on collisions or invalid local transcription policy', async (t) => {
  const { root, run, batch, manifest } = await fixture(t);
  const old = manifest.files[0];
  await writeFile(
    join(batch, 'ready.json'),
    JSON.stringify({ ...manifest, files: ['clip.mov', 'clip.mp4'].map((path) => ({ ...old, path })) }),
  );
  assert.match((await run()).results[0].error, /collision/);
  await writeFile(join(batch, 'ready.json'), JSON.stringify(manifest));
  assert.match((await run()).results[0].error, /identity changed/);
  const other = await fixture(t);
  await mkdir(join(other.root, '.vitrina'));
  await writeFile(
    join(other.root, '.vitrina/incoming.json'),
    JSON.stringify({ whisper: { binary: 'unavailable', model: 'missing' } }),
  );
  assert.match((await other.run()).results[0].error, /Whisper/);
  assert.deepEqual(await readdir(join(root, 'library')), ['index.md']);
});

test('changed release or storage halts approval before publication', async (t) => {
  const { run, storage, git } = await fixture(t);
  const [{ review }] = (await run()).results;
  await mkdir(join(storage, 'vitrina'));
  await writeFile(join(storage, 'vitrina/index.html'), 'concurrent');
  assert.match((await run({ activate: true, review })).results[0].error, /expired/);
  const [{ review: next }] = (await run()).results;
  await mkdir(join(storage, 'Trip/Spring 100%'));
  await writeFile(join(storage, 'Trip/Spring 100%/tone.wav'), 'other');
  assert.match((await run({ activate: true, review: next })).results[0].error, /conflict/);
  assert.equal(await readFile(join(storage, 'vitrina/index.html'), 'utf8'), 'concurrent');
  assert.equal(git('rev-list', '--count', 'HEAD'), '1');
});

test(
  'local timed transcripts require review and retain operator corrections',
  { skip: !process.env.VITRINA_MEDIA_TEST },
  async (t) => {
    const { root, run } = await fixture(t);
    await mkdir(join(root, '.vitrina'));
    const binary = join(root, 'fake-whisper'),
      model = join(root, 'fake-model');
    await writeFile(
      binary,
      `#!/usr/bin/env node
    const args=process.argv;
    require('node:fs').writeFileSync(args[args.indexOf('-of')+1]+'.json',
      JSON.stringify({transcription:[{offsets:{from:1200},text:'Example segment'}]}));
  `,
      { mode: 0o700 },
    );
    await writeFile(model, bytes);
    await writeFile(
      join(root, '.vitrina/incoming.json'),
      JSON.stringify({ whisper: { binary, model, sha256: sha(bytes) } }),
    );
    const first = (await run()).results[0];
    assert.equal(first.state, 'awaiting review', first.error);
    const transcript = join(first.receipt, '..', 'transcript-0.txt');
    assert.equal(await readFile(transcript, 'utf8'), '00:00:01 Example segment');
    await writeFile(transcript, '00:00:01 Corrected segment');
    const second = (await run()).results[0];
    assert.notEqual(first.review, second.review);
    assert.match(await readFile(second.receipt, 'utf8'), /Corrected segment/);
  },
);
