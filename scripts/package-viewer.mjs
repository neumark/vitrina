// Build the archive attached to a Vitrina GitHub Release ([VIT-42](../tickets/VIT-42.md)).
// --record also writes its pin to src/viewer-pin.json, which `vitrina upgrade` ships ([VIT-66](../tickets/VIT-66.md)).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdtemp, copyFile, rm } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { buildInstallation } from '../src/build.mjs';
import { viewerArchiveFiles } from '../src/viewer-assets.mjs';
import pkg from '../package.json' with { type: 'json' };

const args = process.argv.slice(2), record = args[0] === '--record';
if (record) args.shift();
if (args.length > 1 || args[0]?.startsWith('--')) throw new Error('Usage: package-viewer.mjs [--record] [PATH/vitrina-viewer.zip]');
const output = resolve(args[0] || 'vitrina-viewer.zip');
if (basename(output) !== 'vitrina-viewer.zip') throw new Error('Expected release archive filename vitrina-viewer.zip');
const work = await mkdtemp(join(tmpdir(), 'vitrina-viewer-pack-'));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
try {
  const build = join(work, 'build');
  await buildInstallation({ out: build });
  const tag = 'v' + pkg.version;
  const assets = Object.fromEntries(await Promise.all(
    viewerArchiveFiles.map(async name => [name, sha256(await readFile(join(build, name)))]),
  ));
  await writeFile(join(build, 'viewer-manifest.json'), JSON.stringify({ tag, format: 1, configVersion: 1, catalogVersion: 1, assets }) + '\n');
  const archive = join(work, 'vitrina-viewer.zip');
  execFileSync('zip', ['-q', '-X', archive, 'viewer-manifest.json', ...viewerArchiveFiles], { cwd: build });
  await copyFile(archive, output, (await import('node:fs')).constants.COPYFILE_EXCL);
  const pin = { tag, sha256: sha256(await readFile(output)) };
  if (record) await writeFile(new URL('../src/viewer-pin.json', import.meta.url), JSON.stringify(pin, null, 2) + '\n');
  console.log(JSON.stringify(pin));
} finally {
  await rm(work, { recursive: true, force: true });
}
