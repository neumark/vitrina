import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkConfig } from '../src/core.mjs';

const config = JSON.parse(await readFile('examples/demo/config.json', 'utf8'));
test('legacy colors validate and per-mode themes reject unreadable contrast', () => {
  assert.ok(checkConfig(config));
  assert.ok(checkConfig({ ...config, site: { ...config.site, colors: {
    light: { background: '#ffffff', text: '#17202a', accent: '#2459b8' },
    dark: { background: '#10151d', text: '#edf2fa', accent: '#86c3ff' },
  } } }));
  assert.throws(() => checkConfig({ ...config, site: { ...config.site, colors: { dark: { background: '#10151d', text: '#10151d' } } } }), /contrast/);
  assert.throws(() => checkConfig({ ...config, site: { ...config.site, colors: { background: '#ffffff', dark: { text: '#ffffff' } } } }), /either per-mode/);
});
