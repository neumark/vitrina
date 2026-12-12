import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'esbuild';

test('built-in viewers dispatch by MIME and another MIME registers without changing the file view', async () => {
  const { outputFiles } = await build({
    entryPoints: ['web/file-viewers.tsx'], platform: 'node', bundle: true, write: false, format: 'esm',
  });
  const { viewerFor } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
  const props = { url: '/file', title: 'Preview', onError() {} };
  for (const [extensions, tag] of [
    [['mp4', 'webm', 'mov'], 'video'],
    [['mp3', 'm4a', 'ogg', 'wav'], 'audio'],
    [['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'], 'img'],
  ]) {
    for (const extension of extensions) {
      const Viewer = viewerFor('/folder.with-dot/file.' + extension.toUpperCase());
      assert.match(renderToStaticMarkup(React.createElement(Viewer, props)), new RegExp(`<${tag}\\b`));
    }
  }
  assert.equal(viewerFor('/book.pdf'), undefined);
  assert.equal(viewerFor('/folder.wav/file'), undefined);
  assert.equal(viewerFor('/tree.ged'), undefined);
  const TestGedcomViewer = ({ title }) => React.createElement('p', null, title);
  const Gedcom = viewerFor('/tree.ged',
    new Map([['ged', 'application/vnd.example.gedcom']]),
    new Map([['application/vnd.example.gedcom', TestGedcomViewer]]));
  assert.equal(renderToStaticMarkup(React.createElement(Gedcom, props)), '<p>Preview</p>');
});
