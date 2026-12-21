import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { existsSync } from 'node:fs';
import { validateBatch, children, boundedText } from '../src/incoming.mjs';
import { processIncoming } from '../src/process-incoming.mjs';
import { deleteCollection } from '../src/delete-collection.mjs';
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

test('invalid converter policy stops before processing; overrides receive literal arguments and disposable inputs', async t => {
  const { root, run, batch, manifest, file } = await fixture(t);
  const policy = join(root, '.vitrina/incoming.json');
  await mkdir(join(root, '.vitrina'));
  const binary = process.execPath;
  const args = ['{input}', '{output}'];
  for (const conversions of [
    { unknown: { binary, args } }, { mov: { binary: 'ffmpeg', args } },
    { mov: { binary, args: ['{input}'] } }, { mov: { binary, args: ['-i={input}', '{output}'] } },
    { heic: { binary, args: [...args, 42] } },
  ]) {
    await writeFile(policy, JSON.stringify({ conversions }));
    await assert.rejects(run(), /conversion/);
  }
  const input = Buffer.from('0000ftypheic');
  const path = 'Spring 100%/photo.HEIF';
  await rm(file);
  await writeFile(join(batch, 'files', path + '.bin'), input);
  manifest.files = [{ path, bytes: input.length, sha256: sha(input) }];
  await writeFile(join(batch, 'ready.json'), JSON.stringify(manifest));
  const script = join(root, 'test converter.cjs');
  await writeFile(script, `
    const fs = require('node:fs');
    const [input, output, literal] = process.argv.slice(2);
    fs.writeFileSync(__filename + '.log', JSON.stringify({ input, output, literal }));
    fs.writeFileSync(input, 'edited');
    fs.writeFileSync(output, 'not a JPEG');
  `);
  const literal = '$HOME; *';
  const heic = { binary, args: [script, ...args, literal] };
  await writeFile(policy, JSON.stringify({ conversions: { heic } }));
  const result = await run({ automatic: true });
  assert.match(result.results[0].error, /extension mismatch/);
  const log = JSON.parse(await readFile(script + '.log'));
  assert.equal(log.literal, literal);
  assert.match(log.output, /\.jpg$/);
  assert.deepEqual(await readFile(join(log.input, '..', 'original-0.HEIF')), input);
  for (const temp of [log.input, log.output]) await assert.rejects(readFile(temp), { code: 'ENOENT' });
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
    const tool = name => execFileSync('which', [name], { encoding: 'utf8' }).trim();
    const conversions = {
      mov: { binary: tool('ffmpeg'), args: ['-v', 'error', '-i', '{input}', '-c:v', 'libx264',
        '-pix_fmt', 'yuv420p', '-vf', 'scale=32:32', '{output}'] },
      heic: process.platform === 'darwin'
        ? { binary: '/usr/bin/sips', args: ['-s', 'format', 'jpeg', '{input}', '--out', '{output}'] }
        : { binary: tool('magick'), args: ['{input}', '-quality', '90', '{output}'] },
    };
    await writeFile(join(root, '.vitrina/incoming.json'), JSON.stringify({ conversions }));
    const updated = (await run()).results[0];
    assert.equal(updated.state, 'awaiting review', updated.error);
    assert.notEqual(updated.review, job.review);
    const prepared = JSON.parse(await readFile(updated.receipt)).prepared;
    assert.notEqual(prepared[1].sha256, receipt.prepared[1].sha256);
    assert.notEqual(prepared[2].output, receipt.prepared[2].output);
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

test('import-folder previews, publishes and retries one local collection without consuming the queue', async t => {
  const { root, storage, configPath, git, file } = await fixture(t);
  const folder = join(root, 'Camera Roll');
  await mkdir(join(folder, 'Day 1'), { recursive: true });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  await writeFile(join(folder, 'Day 1/100% á.png'), png);
  await writeFile(join(folder, '.DS_Store'), 'ignore');
  const cli = (...args) => JSON.parse(execFileSync(process.execPath, [
    fileURLToPath(new URL('../bin/vitrina.mjs', import.meta.url)), 'import-folder', folder, '--directory', '/Trip', ...args,
  ], { cwd: root, encoding: 'utf8', stdio: 'pipe' }));
  assert.equal(cli().collection, '/Trip/Camera Roll/');
  const preview = cli('--name', 'Holiday', '--dry-run');
  const path = '/Trip/Holiday/Day 1/100% á.png';
  assert.equal(preview.files[0].destination, path);
  assert.deepEqual(preview.skipped, ['.DS_Store']);
  await assert.rejects(readdir(join(root, '.vitrina')), { code: 'ENOENT' });
  assert.throws(() => cli('--apply', '--dry-run'), /Usage/);
  await buildInstallation({ configPath, out: join(root, 'dist') });
  const result = cli('--name', 'Holiday', '--apply');
  assert.equal(result.state, 'published');
  assert.deepEqual(result.paths, [path]);
  assert.deepEqual(await readFile(join(storage, path)), png);
  assert.deepEqual(await readFile(join(folder, 'Day 1/100% á.png')), png);
  assert.deepEqual(await readFile(file), bytes);
  assert.match(await readFile(join(root, 'library', path + '.md'), 'utf8'), /resource:/);
  assert.equal(cli('--name', 'Holiday', '--apply').releaseId, result.releaseId);
  assert.equal(git('rev-list', '--count', 'HEAD'), '2');
  await writeFile(join(folder, 'Day 1/100% á.png'), Buffer.concat([png, png]));
  assert.throws(() => cli('--name', 'Holiday', '--apply'), /Destination conflict/);
  assert.deepEqual(await readFile(join(storage, path)), png);
});

test('import-folder rejects unsafe paths, symlinks and converted collisions; resumes interrupted transfers', async t => {
  const { root, configPath, run, git } = await fixture(t);
  const folder = join(root, 'Album');
  await mkdir(folder);
  const importFolder = { folder, directory: '/' };
  const options = { automatic: true, importFolder };
  await assert.rejects(run(options), /No media/);
  await assert.rejects(run({ ...options, importFolder: { ...importFolder, name: '../other' } }), /collection name/);
  await symlink(configPath, join(folder, 'link.jpg'));
  await assert.rejects(run(options), /symlink/);
  await rm(join(folder, 'link.jpg'));
  await writeFile(join(folder, 'Clip.MOV'), '0000ftypisom');
  assert.equal((await run({ ...options, apply: false })).files[0].destination, '/Album/Clip.mp4');
  await writeFile(join(folder, 'clip.mp4'), '0000ftypisom');
  await assert.rejects(run(options), /Conflicting paths/);
  await rm(join(folder, 'Clip.MOV'));
  await rm(join(folder, 'clip.mp4'));
  await writeFile(join(folder, 'clip.wav'), bytes);
  await buildInstallation({ configPath, out: join(root, 'dist') });
  await assert.rejects(run({ ...options, checkpoint: async stage => {
    if (stage === 'transfer') throw new Error('interrupted');
  } }), /interrupted/);
  assert.equal((await run(options)).state, 'published');
  assert.equal(git('rev-list', '--count', 'HEAD'), '2');
});

test('delete-collection binds review to contents and archives only the selected subtree', async t => {
  const { root, configPath, storage, run, git, file } = await fixture(t);
  const folder = join(root, 'Album 1');
  await mkdir(join(folder, 'Day'), { recursive: true });
  await writeFile(join(folder, 'Day/a.wav'), bytes);
  await buildInstallation({ configPath, out: join(root, 'dist') });
  await run({ automatic: true, importFolder: { folder, directory: '/Trip' } });
  const directory = '/Trip/Album 1';
  const remove = options => deleteCollection({ configPath, directory, ...options });
  for (const bad of ['/', '/vitrina', '/Trip/../Album', '/Trip/incoming'])
    await assert.rejects(remove({ directory: bad }), /collection|Protected/);
  await assert.rejects(remove({ directory: '/Trip' }), /pending uploads/);
  await assert.rejects(remove({ apply: true }), /preview/i);
  const before = git('rev-parse', 'HEAD');
  const plan = await remove();
  assert.deepEqual(plan.files.map(file => file.path).sort(), [
    '/Trip/Album 1/Day/a.wav', '/Trip/Album 1/Day/a.wav.md', '/Trip/Album 1/Day/index.md', '/Trip/Album 1/index.md',
  ]);
  assert.deepEqual(plan.updateNotes, ['/Trip/index.md']);
  const media = join(storage, directory, 'Day/a.wav');
  await writeFile(media, 'changed');
  await assert.rejects(remove({ apply: true, review: plan.review }), /changed/);
  assert.equal(git('rev-parse', 'HEAD'), before);
  await writeFile(media, bytes);
  await writeFile(join(storage, directory, 'notes.txt'), 'unmanaged');
  await assert.rejects(remove(), /Unmanaged/);
  await rm(join(storage, directory, 'notes.txt'));
  const result = await remove({ apply: true, review: plan.review });
  assert.equal(result.activated, true);
  assert.deepEqual(await readFile(join(result.archive, 'files', directory, 'Day/a.wav')), bytes);
  assert.deepEqual(await readFile(file), bytes);
  await assert.rejects(readdir(join(storage, directory)), { code: 'ENOENT' });
  await assert.rejects(readdir(join(root, 'library', directory)), { code: 'ENOENT' });
  assert.doesNotMatch(await readFile(join(storage, 'Trip/index.md'), 'utf8'), /Album/);
  assert.equal(git('status', '--porcelain', '--', 'library'), '');
  const baseline = JSON.parse(await readFile(join(root, '.vitrina/okf-baseline.json')));
  assert.ok(!Object.keys(baseline).some(p => p.startsWith(directory + '/')));
});

const sftpServer = ['/usr/libexec/sftp-server', '/usr/lib/openssh/sftp-server'].find(existsSync);
test('key-only CLI uses the actual OpenSSH SFTP subsystem for publication and removal',
  { skip: !sftpServer || !process.env.VITRINA_RSYNC_TEST }, async t => {
    const { root, storage, configPath, batch } = await fixture(t);
    await rm(batch, { recursive: true });
    await mkdir(join(root, '.vitrina'));
    await writeFile(join(root, '.vitrina/operator.json'), JSON.stringify({ storage: {
      type: 'storagebox', host: 'u123-sub1.your-storagebox.de', sshPort: 23, identityFile: 'test key',
    } }));
    await writeFile(join(root, 'test key'), 'synthetic', { mode: 0o600 });
    await writeFile(join(root, '.env'), 'VITRINA_STORAGEBOX_USER=invalid-unpaired\n');
    await buildInstallation({ configPath, out: join(root, 'dist') });
    await writeFile(join(root, 'ssh'), `#!/bin/sh
set -eu
test "$1" = -F
grep -q 'IdentityAgent none' "$2"
grep -q 'StrictHostKeyChecking yes' "$2"
shift 2
cd "$FIXTURE_STORAGE"
if [ "$1" = -s ]; then
  test "$2" = vitrina-subvolume
  test "$3" = sftp
  exec "${sftpServer}"
fi
test "$1" = vitrina-subvolume
shift
exec sh -c "$*"
`, { mode: 0o700 });
    const cli = (...args) => JSON.parse(execFileSync(process.execPath, [
      fileURLToPath(new URL('../bin/vitrina.mjs', import.meta.url)), ...args,
    ], { cwd: root, env: { ...process.env, PATH: root + ':' + process.env.PATH, FIXTURE_STORAGE: storage }, encoding: 'utf8' }));
    assert.equal(cli('check').ok, true);
    assert.equal(cli('doctor').items, 0);
    const name = "Summer's day 100%.wav";
    await writeFile(join(storage, 'Trip/incoming', name), bytes);
    const first = cli('process-incoming').results[0];
    assert.equal(first.state, 'published');
    assert.deepEqual(await readFile(join(storage, 'Trip', name)), bytes);
    const plan = cli('delete-collection', '/Trip');
    const removed = cli('delete-collection', '/Trip', '--review', plan.review, '--apply');
    assert.equal(removed.activated, true);
    assert.deepEqual(await readFile(join(removed.archive, 'files/Trip', name)), bytes);
    assert.equal(cli('doctor').items, 0);
  });

test('process-incoming publishes loose and browser files once and leaves partials alone', async (t) => {
  const { root, storage, configPath, git, file } = await fixture(t);
  await buildInstallation({ configPath, out: join(root, 'dist') });
  await mkdir(join(storage, 'incoming/Folder'), { recursive: true });
  const loose = join(storage, 'incoming/Folder/music.wav');
  await writeFile(loose, bytes);
  await mkdir(join(storage, 'incoming/Other/Day'), { recursive: true });
  await writeFile(join(storage, 'incoming/Other/Day/music.wav'), bytes);
  await writeFile(loose + '.uploading', 'partial');
  const cli = (...args) => JSON.parse(execFileSync(process.execPath, [
    fileURLToPath(new URL('../bin/vitrina.mjs', import.meta.url)), 'process-incoming', ...args,
  ], { cwd: root, encoding: 'utf8' }));
  assert.equal(cli('--dry-run').loose[0].path, 'Folder/music.wav');
  assert.equal(git('rev-list', '--count', 'HEAD'), '1');
  assert.deepEqual(cli().results.map(job => job.state), ['published', 'published']);
  for (const input of [loose, file]) await assert.rejects(readFile(input), { code: 'ENOENT' });
  assert.equal(await readFile(loose + '.uploading', 'utf8'), 'partial');
  assert.deepEqual(await readdir(join(storage, 'incoming')), ['Folder']);
  assert.deepEqual(await readdir(join(storage, 'Trip/incoming')), []);
  for (const path of ['Folder/music.wav', 'Trip/Spring 100%/tone.wav']) {
    assert.deepEqual(await readFile(join(storage, path)), bytes);
    assert.deepEqual(await readFile(join(storage, path + '.md')), await readFile(join(root, 'library', path + '.md')));
  }
  cli();
  assert.equal(git('rev-list', '--count', 'HEAD'), '3');
});

test('automatic cleanup resumes after removing readiness without touching unrelated partials', async t => {
  const { root, configPath, batch, run } = await fixture(t);
  await buildInstallation({ configPath, out: join(root, 'dist') });
  const other = randomUUID();
  await mkdir(join(batch, '..', other));
  const interrupted = await run({ automatic: true, checkpoint: async stage => {
    if (stage === 'retire') throw new Error('interrupted');
  } });
  assert.equal(interrupted.results[0].error, 'interrupted');
  assert.deepEqual(await readdir(batch), []);
  const retry = await run({ automatic: true });
  assert.deepEqual(retry.results, []);
  assert.deepEqual(retry.partial, [`/Trip/incoming/${other}/`]);
  assert.deepEqual(await readdir(join(batch, '..')), [other]);
});

test('automatic cleanup retires legacy receipts but preserves unexpected batch files', async t => {
  const { root, configPath, batch, run, git } = await fixture(t);
  await buildInstallation({ configPath, out: join(root, 'dist') });
  const extra = join(batch, 'files/Spring 100%/late.bin');
  const first = await run({ automatic: true, checkpoint: async stage => {
    if (stage === 'cleanup') await writeFile(extra, 'unprocessed');
  } });
  assert.match(first.results[0].error, /Unexpected contents/);
  assert.equal(await readFile(extra, 'utf8'), 'unprocessed');
  await rm(extra);
  const receipt = join(root, '.vitrina/incoming', sha(first.results[0].path), 'receipt.json');
  const ledger = JSON.parse(await readFile(receipt));
  await writeFile(receipt, JSON.stringify({ ...ledger, finished: true }));
  const before = git('rev-parse', 'HEAD');
  const retry = await run({ automatic: true });
  assert.equal(retry.results[0].state, 'published', retry.results[0].error);
  assert.deepEqual(await readdir(join(batch, '..')), []);
  assert.equal(git('rev-parse', 'HEAD'), before);
});

test('process-uploads uses the instance key and subaccount root for hybrid discovery', async t => {
  const { root, configPath } = await fixture(t);
  await writeFile(configPath, JSON.stringify({ ...base, operator: {
    storage: { type: 'rsync', remote: 'storagebox:storage', sshPort: 23 },
  } }));
  await mkdir(join(root, '.vitrina'));
  await writeFile(join(root, '.vitrina/operator.json'), JSON.stringify({
    storage: { type: 'webdav', url: 'https://u123-sub5.your-storagebox.de/' },
  }));
  await writeFile(join(root, '.env'), 'VITRINA_STORAGEBOX_USER=u123-sub5\nVITRINA_STORAGEBOX_PASSWORD=test\n');
  await writeFile(join(root, 'rsync'), `#!/usr/bin/env node
const fs = require('node:fs');
const ssh = process.argv[process.argv.indexOf('-e') + 1];
const file = /^ssh -F "(.+)"$/.exec(ssh)?.[1];
fs.writeFileSync('connection.json', JSON.stringify({
  remote: process.argv.at(-1), file, config: file && fs.readFileSync(file, 'utf8')
}));
console.log('drwxr-xr-x 0 2026/01/01 00:00:00 incoming');
console.log('-rw------- 1 2026/01/01 00:00:00 incoming/audio.wav');
`, { mode: 0o700 });
  async function scan() {
    const output = execFileSync(process.execPath, [
      fileURLToPath(new URL('../bin/vitrina.mjs', import.meta.url)), 'process-uploads', '--dry-run', '--config', configPath,
    ], { env: { ...process.env, PATH: root + ':' + process.env.PATH }, cwd: root, stdio: 'pipe' });
    assert.equal(JSON.parse(output).loose[0].path, 'audio.wav');
    return JSON.parse(await readFile(join(root, 'connection.json')));
  }
  await assert.rejects(scan(), /Missing storagebox-subvolume-key/);
  await assert.rejects(readFile(join(root, 'connection.json')), { code: 'ENOENT' });
  const key = join(root, 'storagebox-subvolume-key');
  await writeFile(key, 'synthetic', { mode: 0o600 });
  const { remote, file, config } = await scan();
  assert.equal(remote, 'vitrina-subvolume:');
  assert.ok(config.includes(`IdentityFile "${key}"`));
  assert.match(config, /HostName u123-sub5\.your-storagebox\.de\s+User u123-sub5\s+Port 23/);
  assert.match(config, /IdentitiesOnly yes/);
  assert.match(config, /IdentityAgent none/);
  await assert.rejects(readFile(file), { code: 'ENOENT' });
  await rm(join(root, '.vitrina/operator.json'));
  await rm(join(root, 'connection.json'));
  await assert.rejects(scan(), /Storage Box SSH requires a subaccount/);
  await assert.rejects(readFile(join(root, 'connection.json')), { code: 'ENOENT' });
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
if [ "$1" = -G ]; then echo 'hostname fixture'; exit 0; fi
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
