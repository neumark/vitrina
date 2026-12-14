import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, symlink } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildIndex, parseRsyncListing } from '../src/indexer.mjs';
import { validateSuggestions } from '../src/suggestions.mjs';
import { searchFulltext } from '../src/fulltext.mjs';
import { buildInstallation } from '../src/build.mjs';
import { deploy, deployTransport } from '../src/deploy.mjs';
import { DatabaseSync } from 'node:sqlite';

function commitLibrary(root) {
  execFileSync('git',['add','library'],{cwd:root});
  execFileSync('git',['-c','user.name=Tests','-c','user.email=test@example.invalid','commit','-qm','Reviewed OKF'],{cwd:root});
}

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'vitrina-index-'));
  await mkdir(join(root, 'storage/family'), { recursive: true });
  await mkdir(join(root, 'library/family'), { recursive: true });
  await mkdir(join(root, 'dist'));
  const config = {
    version: 1, site: { url: 'https://family.test/vitrina/index.html', name: 'Family' }, libraryUrl: 'https://family.test/',
    directorySources: [{ id: 'legacy', type: 'apache', url: '../' }], inventory: 'legacy',
    extensions: ['mp4', 'pdf'], display: { title: 'title', tags: 'tags' }, fullText: { transcripts: true },
    operator: { storage: { type: 'local', root: 'storage' } },
  };
  await writeFile(join(root, 'config.json'), JSON.stringify(config));
  const { operator, ...publicConfig } = config;
  await writeFile(join(root, 'dist/config.json'), JSON.stringify(publicConfig));
  await writeFile(join(root, 'storage/family/árvíz 100%.mp4'), 'synthetic video');
  await writeFile(join(root, 'storage/bare.pdf'), 'synthetic document');
  await writeFile(join(root, 'library/index.md'), '---\nokf_version: "0.3"\ntitle: Family\n---\n\n- [Family](family/)\n');
  await writeFile(join(root, 'library/family/index.md'), '# Family\n\n- [Video](%C3%A1rv%C3%ADz%20100%25.mp4.md)\n- [Ghost](ghost.mp4.md)\n');
  await writeFile(join(root, 'library/family/árvíz 100%.mp4.md'), '---\ntype: Video\ntitle: Family video\ntags: [reunion]\nresource: "%C3%A1rv%C3%ADz%20100%25.mp4"\n---\n\n## Transcript\n\n00:01 Hello family\n');
  await writeFile(join(root, 'library/family/ghost.mp4.md'), '---\ntype: Video\nresource: ghost.mp4\n---\n');
  execFileSync('git',['init','-q'],{cwd:root});
  commitLibrary(root);
  return { root, config };
}

test('complete local physical inventory joins OKF without inventing stale files', async () => {
  const { root, config } = await fixture(), out = join(root, 'dist/data');
  const dry = await buildIndex(join(root, 'config.json'), out, { dryRun: true });
  assert.equal(dry.items, 2);
  assert.deepEqual(dry.paths, ['/bare.pdf', '/family/árvíz 100%.mp4']);
  await assert.rejects(readFile(join(out, 'current.json')));
  const result = await buildIndex(join(root, 'config.json'), out);
  assert.equal(result.items, 2);
  const pointer = JSON.parse(await readFile(join(out, 'current.json'), 'utf8'));
  const catalog = JSON.parse(await readFile(join(out, pointer.catalogUrl), 'utf8'));
  const suggestions = JSON.parse(await readFile(join(out, pointer.suggestionsUrl), 'utf8'));
  const browse = JSON.parse(await readFile(join(out, pointer.browseUrl), 'utf8'));
  assert.deepEqual(catalog.items.map(item => item.path), ['/bare.pdf', '/family/árvíz 100%.mp4']);
  assert.deepEqual(catalog.items[1].metadata.tags, ['reunion']);
  assert.equal(catalog.items[0].description, undefined);
  assert.equal(browse.catalogHash, result.catalogHash);
  assert.equal(browse.folders.find(folder => folder.path === '/family/').count, 1);
  await validateSuggestions(suggestions, catalog, config);
  assert.equal((await searchFulltext(join(out, pointer.fullTextUrl), result.catalogHash, 'hello'))[0].path, '/family/árvíz 100%.mp4');
  assert.equal(JSON.parse(await readFile(join(root, 'dist/config.json'), 'utf8')).catalogUrl, '/vitrina/data/current.json');
  assert.doesNotMatch(JSON.stringify(catalog), /inventory\.invalid|ghost\.mp4/);
});

test('missing referenced OKF or symlinked inventory refuses to replace prior pointer', async () => {
  const { root } = await fixture(), out = join(root, 'dist/data');
  await mkdir(out);
  await writeFile(join(out, 'current.json'), '{"previous":true}\n');
  await writeFile(join(root, 'library/family/index.md'), '# Family\n\n- [Missing](missing/)\n');
  commitLibrary(root);
  await assert.rejects(buildIndex(join(root, 'config.json'), out), /missing|HTTP 404|incomplete/i);
  assert.equal(await readFile(join(out, 'current.json'), 'utf8'), '{"previous":true}\n');
  const unsafe = await fixture();
  await symlink(join(unsafe.root, 'storage/bare.pdf'), join(unsafe.root, 'storage/linked.mp4'));
  await assert.rejects(buildIndex(join(unsafe.root, 'config.json'), join(unsafe.root, 'dist/data'), { dryRun: true }), /Symlink/);
});

test('rsync listing parser preserves encoded-looking literal names and rejects partial HTML', () => {
  assert.deepEqual(parseRsyncListing('-rw-r--r--            1 2026/12/10 08:02:01 family/incoming/test.mp4'), []);
  const listing = 'drwxr-xr-x           10 2026/12/10 08:02:01 .\n-rw-r--r--          123 2026/12/10 08:02:01 family/árvíz 100%.mp4\n';
  assert.deepEqual(parseRsyncListing(listing), ['/family/árvíz 100%.mp4']);
  assert.throws(() => parseRsyncListing('<html>login</html>'), /Unrecognized/);
  assert.throws(() => parseRsyncListing('lrwxrwxrwx            1 2026/12/10 08:02:01 family/link.mp4'), /Symlink/);
});

test('a Git instance never indexes uncommitted notes or publishes from a worktree', async () => {
  const {root}=await fixture();
  const path=join(root,'config.json'), out=join(root,'dist/data');
  await writeFile(join(root,'library/family/new.md'),'# New unreviewed note\n');
  await assert.rejects(buildIndex(path,out,{committedOKF:false}),/requires committed OKF/);
  assert.equal((await buildIndex(path,out,{dryRun:true})).dirtyOKF,true);
});

test('a committed index records and publishes the same OKF tree despite staged and unrelated edits', async () => {
  const { root, config } = await fixture();
  const configPath = join(root, 'config.json'), dist = join(root, 'dist'), out = join(dist, 'data');
  delete config.site.url;
  config.site.basePath = '/vitrina/';
  config.libraryUrl = '/';
  await writeFile(configPath, JSON.stringify(config));
  await buildInstallation({ configPath, out: dist });
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const commit = message => git('-c', 'user.name=Vitrina test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', message);
  const indexedCommit = git('rev-parse', 'HEAD'), tree = git('rev-parse', 'HEAD:library');
  const name = 'library/family/árvíz 100%.mp4.md';
  const reviewed = await readFile(join(root, name), 'utf8');
  await writeFile(join(root, name), reviewed.replace('Family video', 'Staged title'));
  git('add', name);
  const result = await buildIndex(configPath, out, { committedOKF: true });
  assert.equal(result.dirtyOKF, true);
  assert.equal(result.okfCommit, indexedCommit);
  assert.equal(result.okfTree, tree);
  const pointer = JSON.parse(await readFile(join(out, 'current.json'), 'utf8'));
  const catalog = JSON.parse(await readFile(join(out, pointer.catalogUrl), 'utf8'));
  assert.equal(catalog.items[1].metadata.title, 'Family video');
  const db = new DatabaseSync(join(out, pointer.fullTextUrl), { readOnly: true });
  try {
    const meta = db.prepare('SELECT value FROM meta WHERE key=?');
    assert.equal(meta.get('okfCommit').value, indexedCommit);
    assert.equal(meta.get('okfTree').value, tree);
    assert.equal(meta.get('inventoryScannedAt').value, result.inventoryScannedAt);
  } finally { db.close(); }
  git('restore', '--staged', name);
  await writeFile(join(root, 'README.md'), 'Unrelated');
  git('add', 'README.md');
  commit('Unrelated change');
  assert.notEqual(git('rev-parse', 'HEAD'), indexedCommit);
  await deploy(configPath, dist, { apply: true, activate: true });
  assert.equal(await readFile(join(root, 'storage/family/árvíz 100%.mp4.md'), 'utf8'), reviewed);
  const entry = join(root, 'storage/vitrina/index.html');
  const active = await readFile(entry, 'utf8');
  git('add', name);
  commit('OKF changed');
  const remote = deployTransport({ type: 'local', root: join(root, 'storage') });
  await assert.rejects(deploy(configPath, dist, { remote, apply: true, activate: true }), /Committed OKF changed/);
  assert.equal(await readFile(entry, 'utf8'), active);
});
