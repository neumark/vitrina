// Builds an installation using package-owned assets ([VIT-8](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-8.md), [VIT-17](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-17.md), [VIT-21](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-21.md)).
import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile, lstat, realpath } from 'node:fs/promises';
import { resolve, join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { checkConfig } from './core.mjs';

const asset = path => fileURLToPath(new URL(path, import.meta.url));
const require = createRequire(import.meta.url);

// Shared public config staging for built and downloaded viewers ([VIT-42](../tickets/VIT-42.md)).
export async function writeBrowserConfig(config, configPath, output, protectedNames = []) {
  const { operator, ...browserConfig } = config;
  if (typeof config.metadataSchema === 'string' && !/^[a-z][a-z0-9+.-]*:/i.test(config.metadataSchema)) {
    const instance = resolve(dirname(configPath));
    const source = resolve(instance, config.metadataSchema);
    const name = relative(instance, source);
    if (!name || name.startsWith('..' + sep) || name === '..' || name.split(sep).some(part => part.startsWith('.')) || !name.endsWith('.json'))
      throw new Error('Unsafe instance metadata schema path');
    const info = await lstat(source);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 1024 * 1024 || !(await realpath(source)).startsWith(await realpath(instance) + sep))
      throw new Error('Unsafe instance metadata schema');
    if (protectedNames.includes(name.split(sep).join('/'))) throw new Error('Instance metadata schema conflicts with a viewer asset');
    const target = join(output, name);
    await mkdir(dirname(target), { recursive: true });
    await cp(source, target);
  }
  await writeFile(join(output, 'config.json'), JSON.stringify(browserConfig, null, 2) + '\n');
}

export async function buildInstallation({ configPath, out = 'dist' } = {}) {
  const output = resolve(out);
  const config = configPath
    ? checkConfig(JSON.parse(await readFile(resolve(configPath), 'utf8')))
    : null;
  await mkdir(output, { recursive: true });
  await build({
    entryPoints: [asset('../web/app.tsx')],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    outfile: join(output, 'app.js'),
    minify: true,
  });
  await build({
    entryPoints: [asset('../web/fulltext-worker.ts')],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    outfile: join(output, 'fulltext-worker.js'),
    minify: true,
  });
  await cp(require.resolve('@sqlite.org/sqlite-wasm/sqlite3.wasm'), join(output, 'sqlite3.wasm'));
  await cp(join(dirname(require.resolve('@sqlite.org/sqlite-wasm/package.json')), 'LICENSE.md'), join(output, 'sqlite3.LICENSE.md'));
  await cp(asset('../web/index.html'), join(output, 'index.html'));
  // The typeface travels inside the stylesheet, so the release file list stays the same ([VIT-58](../tickets/VIT-58.md)).
  await build({
    entryPoints: [asset('../web/style.css')],
    bundle: true,
    loader: { '.woff2': 'dataurl' },
    // The font's licence requires its text to accompany every copy.
    banner: { css: `/*!\n${await readFile(asset('../web/fonts/OFL.txt'), 'utf8')}*/` },
    outfile: join(output, 'style.css'),
    minify: true,
  });
  for (const name of ['favicon-16.png', 'favicon-32.png', 'apple-touch-icon.png'])
    await cp(asset('../web/' + name), join(output, name));
  await cp(asset('../schemas'), join(output, 'schemas'), { recursive: true });
  if (config) {
    for (const name of ['welcome.wav', 'files.json', 'descriptions.json'])
      await rm(join(output, name), { force: true });
    await writeBrowserConfig(config, configPath, output);
  } else {
    const demo = asset('../examples/demo/config.json');
    await cp(join(dirname(demo), 'welcome.wav'), join(output, 'welcome.wav'));
    await writeBrowserConfig(checkConfig(JSON.parse(await readFile(demo, 'utf8'))), demo, output);
    const { buildIndex } = await import('./indexer.mjs');
    await buildIndex(demo, join(output, 'data'), { committedOKF: true });
  }
  return { out: output, configured: Boolean(config) };
}
