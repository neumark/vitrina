// Builds an installation using package-owned assets ([VIT-8](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-8.md)).
import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkConfig } from './core.mjs';

const asset = path => fileURLToPath(new URL(path, import.meta.url));

export async function buildInstallation({ configPath, out = 'dist' } = {}) {
  const output = resolve(out);
  const config = configPath
    ? checkConfig(JSON.parse(await readFile(resolve(configPath), 'utf8')))
    : null;
  await mkdir(output, { recursive: true });
  await build({
    entryPoints: [asset('../web/app.mjs')],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    outfile: join(output, 'app.js'),
    minify: true,
  });
  await cp(asset('../web/index.html'), join(output, 'index.html'));
  await cp(asset('../web/style.css'), join(output, 'style.css'));
  await cp(asset('../schemas'), join(output, 'schemas'), { recursive: true });
  if (config) {
    for (const name of ['welcome.wav', 'files.json', 'descriptions.json'])
      await rm(join(output, name), { force: true });
    // Keep instance operator settings out of browser artifacts ([VIT-23](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-23.md)).
    const { operator, ...browserConfig } = config;
    await writeFile(join(output, 'config.json'), JSON.stringify(browserConfig, null, 2) + '\n');
  } else {
    await cp(asset('../examples/demo'), output, { recursive: true });
  }
  return { out: output, configured: Boolean(config) };
}
