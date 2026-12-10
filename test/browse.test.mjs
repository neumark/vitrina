import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFolders, breadcrumbs, folderHref } from '../src/browse.mjs';

test('literal folders keep mixed media, bare root files and unique descendant counts', () => {
  const items = [
    { path: '/bare.pdf', metadata: {} },
    { path: '/family-events/reunion/clip.mp4', metadata: {} },
    { path: '/family-events/reunion/group.jpg', metadata: {} },
    { path: '/family-events/undated.txt', metadata: {} },
    { path: '/family-events/reunion/clip.mp4', metadata: {} },
  ];
  const folders = buildFolders(items);
  assert.equal(folders.get('/').count, 4);
  assert.deepEqual(folders.get('/').direct.map(item => item.path), ['/bare.pdf']);
  assert.deepEqual([...folders.get('/').children], ['/family-events/']);
  assert.equal(folders.get('/family-events/').count, 3);
  assert.deepEqual(folders.get('/family-events/').direct.map(item => item.path), ['/family-events/undated.txt']);
  assert.equal(folders.get('/family-events/reunion/').count, 2);
  assert.deepEqual(breadcrumbs('/family-events/reunion/').map(crumb => crumb.name), ['Library', 'family-events', 'reunion']);
  assert.deepEqual(breadcrumbs('/family-events/reunion/clip.mp4', true).at(-1), { name: 'clip.mp4', path: null });
});

test('folder URLs preserve full path, spaces and literal percent', () => {
  const href = folderHref('/family events/100% reunion/');
  assert.equal(new URLSearchParams(href.split('?')[1]).get('path'), '/family events/100% reunion/');
});
