import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, symlink } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildIndex, parseRsyncListing } from '../src/indexer.mjs';
import { validateSuggestions } from '../src/suggestions.mjs';
import { searchFulltext } from '../src/fulltext.mjs';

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
  await assert.rejects(buildIndex(join(root, 'config.json'), out), /missing|HTTP 404|incomplete/i);
  assert.equal(await readFile(join(out, 'current.json'), 'utf8'), '{"previous":true}\n');
  const unsafe = await fixture();
  await symlink(join(unsafe.root, 'storage/bare.pdf'), join(unsafe.root, 'storage/linked.mp4'));
  await assert.rejects(buildIndex(join(unsafe.root, 'config.json'), join(unsafe.root, 'dist/data'), { dryRun: true }), /Symlink/);
});

test('rsync listing parser preserves encoded-looking literal names and rejects partial HTML', () => {
  const listing = 'drwxr-xr-x           10 2026/12/10 08:02:01 .\n-rw-r--r--          123 2026/12/10 08:02:01 family/árvíz 100%.mp4\n';
  assert.deepEqual(parseRsyncListing(listing), ['/family/árvíz 100%.mp4']);
  assert.throws(() => parseRsyncListing('<html>login</html>'), /Unrecognized/);
  assert.throws(() => parseRsyncListing('lrwxrwxrwx            1 2026/12/10 08:02:01 family/link.mp4'), /Symlink/);
});

test('a Git instance rejects untracked OKF that deploy would not publish', async () => {
  const { root } = await fixture();
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', 'library'], { cwd: root });
  await writeFile(join(root, 'library/family/new.md'), '# New unreviewed note\n');
  await assert.rejects(buildIndex(join(root, 'config.json'), join(root, 'dist/data'), { dryRun: true }), /untracked OKF/);
  execFileSync('git', ['add', 'library/family/new.md'], { cwd: root });
  assert.equal((await buildIndex(join(root, 'config.json'), join(root, 'dist/data'), { dryRun: true })).items, 2);
});
