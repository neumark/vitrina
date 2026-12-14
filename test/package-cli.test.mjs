import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

test('release lockfile resolves dependencies from the registry, not local symlinks', async () => {
  const lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'));
  for (const [path, entry] of Object.entries(lock.packages)) {
    assert.notEqual(entry.link, true, `local link in ${path}`);
    if (entry.resolved) assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\//, `non-registry dependency in ${path}`);
  }
});

test('npm package includes executable and browser build assets', () => {
  const [pack] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json'], {
    cwd: root, encoding: 'utf8', timeout: 30000,
  }));
  const files = new Map(pack.files.map(file => [file.path, file]));
  for (const name of ['bin/vitrina.mjs', 'src/build.mjs', 'src/indexer.mjs', 'src/deploy.mjs', 'src/fulltext.mjs', 'web/app.tsx', 'web/fulltext-worker.ts', 'web/index.html', 'web/favicon-16.png', 'web/favicon-32.png', 'web/apple-touch-icon.png', 'web/style.css', 'schemas/config.schema.json'])
    assert.ok(files.has(name), `missing packaged ${name}`);
  assert.ok(files.get('bin/vitrina.mjs').mode & 0o111, 'CLI is not executable');
  assert.ok(![...files.keys()].some(path => /(^|\/)(\.env|node_modules|dist|tickets)(\/|$)/.test(path)));
});

test('CLI builds an external instance using only package assets', async () => {
  const fixture = await mkdtemp(join(tmpdir(), 'vitrina-instance-'));
  const config = JSON.parse(await readFile(join(root, 'examples/demo/config.json')));
  delete config.site.url;
  config.site.basePath = '/vitrina/';
  config.libraryUrl = '/';
  config.operator = { storage: { type: 'local', root: 'storage' }, agentHarness: { protocol: 'json-stdio', command: ['/Volumes/private-operator-mount/run'] } };
  config.metadataSchema = 'family-metadata.schema.json';
  await writeFile(join(fixture, 'config.json'), JSON.stringify(config));
  await writeFile(join(fixture, 'family-metadata.schema.json'), JSON.stringify({ type: 'object' }));
  await mkdir(join(fixture, '.vitrina'));
  await writeFile(join(fixture, '.vitrina/operator.json'), JSON.stringify({ agentHarness: { protocol: 'json-stdio', command: ['/Volumes/private-operator-mount/synthetic-secret'] } }));
  const output = execFileSync(process.execPath, [join(root, 'bin/vitrina.mjs'), 'build', '--config', 'config.json', '--out', 'dist'], {
    cwd: fixture, encoding: 'utf8', timeout: 30000,
  });
  assert.equal(JSON.parse(output).configured, true);
  assert.match(await readFile(join(fixture, 'dist/app.js'), 'utf8'), /Vitrina/);
  assert.match(await readFile(join(fixture, 'dist/config.json'), 'utf8'), /Vitrina demo/);
  assert.doesNotMatch(await readFile(join(fixture, 'dist/config.json'), 'utf8'), /operator|private-operator-mount/);
  async function scan(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await scan(path);
      else if (!/\.(?:wasm|wav)$/.test(entry.name))
        assert.doesNotMatch(await readFile(path, 'utf8'), /private-operator-mount|synthetic-secret|VITRINA_STORAGEBOX_PASSWORD/);
    }
  }
  await scan(join(fixture, 'dist'));
  assert.deepEqual(JSON.parse(await readFile(join(fixture, 'dist/family-metadata.schema.json'), 'utf8')), { type: 'object' });
  assert.ok((await readFile(join(fixture, 'dist/sqlite3.wasm'))).length > 100_000);
  for (const [name, size] of [['favicon-16.png', 16], ['favicon-32.png', 32], ['apple-touch-icon.png', 180]]) {
    const bytes = await readFile(join(fixture, 'dist', name));
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(bytes.readUInt32BE(16), size);
    assert.equal(bytes.readUInt32BE(20), size);
  }
  assert.match(await readFile(join(fixture, 'dist/sqlite3.LICENSE.md'), 'utf8'), /Apache License/);
  await mkdir(join(fixture, 'storage'));
  await mkdir(join(fixture, 'library'));
  await writeFile(join(fixture, 'storage/welcome.wav'), 'synthetic audio');
  await writeFile(join(fixture, 'library/index.md'), '---\nokf_version: "0.3"\ntitle: Demo\n---\n\n- [Welcome](welcome.wav)\n');
  execFileSync('git', ['init', '-q'], { cwd: fixture });
  execFileSync('git', ['add', 'library'], { cwd: fixture });
  execFileSync('git', ['-c','user.name=Tests','-c','user.email=test@example.invalid','commit','-qm','notes'], { cwd: fixture });
  const index = JSON.parse(execFileSync(process.execPath, [join(root, 'bin/vitrina.mjs'), 'index', '--config', 'config.json', '--out', 'dist/data'], { cwd: fixture, encoding: 'utf8', timeout: 30000 }));
  assert.equal(index.items, 1);
  assert.match(await readFile(join(fixture, 'dist/data/current.json'), 'utf8'), /browseUrl/);
  const deploy = JSON.parse(execFileSync(process.execPath, [join(root, 'bin/vitrina.mjs'), 'deploy', '--config', 'config.json', '--out', 'dist'], { cwd: fixture, encoding: 'utf8', timeout: 30000 }));
  assert.equal(deploy.dryRun, true);
  assert.equal(deploy.activated, false);
  assert.ok(deploy.paths.some(path => path.endsWith('/catalog.json')));
  const active = JSON.parse(execFileSync(process.execPath, [join(root, 'bin/vitrina.mjs'), 'deploy', '--config', 'config.json', '--out', 'dist', '--apply', '--activate'], { cwd: fixture, encoding: 'utf8', timeout: 30000 }));
  assert.equal(active.activated, true);
  assert.match(await readFile(join(fixture, 'storage/vitrina/index.html'), 'utf8'), new RegExp(active.appId));
  assert.match(await readFile(join(fixture, 'storage/index.md'), 'utf8'), /Welcome/);
});
