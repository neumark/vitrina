// Local collections enter the same publication pipeline as incoming batches,
// without writing a queue, publishing source paths, or retiring local files.
import { createHash } from 'node:crypto';
import { lstat, readdir } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { formats, validPath, validateFiles } from './incoming.mjs';
import { convertedName, detect, fileDigest } from './prepare-media.mjs';

export async function folderBatch({ folder, directory, name }, config) {
  const source = resolve(folder);
  const collection = name ?? basename(source);
  if (!directory?.startsWith('/') || !collection || collection.includes('/'))
    throw new Error('Expected an absolute library --directory and a single collection name');
  const parent = directory.replace(/\/$/, '') + '/' + collection + '/';
  if (!validPath(parent.slice(1, -1))) throw new Error('Invalid collection path');
  if (!(await lstat(source)).isDirectory()) throw new Error('Expected a local folder, not a file or symlink');

  const files = [], skipped = [];
  let total = 0, entries = 0;
  async function walk(prefix) {
    const names = await readdir(join(source, prefix));
    if ((entries += names.length) > 10000) throw new Error('Folder entry limit exceeded');
    for (const name of names.sort()) {
      const path = prefix + name;
      if (name.startsWith('.')) {
        skipped.push(path);
        continue;
      }
      if (!validPath(path)) throw new Error(`Invalid import path: ${path}`);
      const input = join(source, path);
      const info = await lstat(input);
      if (info.isDirectory()) {
        await walk(path + '/');
        continue;
      }
      if (!info.isFile() || !formats.test(path)) throw new Error(`Unsupported file or symlink: ${path}`);
      if (files.length >= 1000 || !info.size || info.size > 8 * 2 ** 30 || (total += info.size) > 32 * 2 ** 30)
        throw new Error(`Import file count or size limit exceeded: ${path}`);
      await detect(input, path);
      files.push({ path, bytes: info.size, sha256: await fileDigest(input) });
    }
  }
  await walk('');
  if (!files.length) throw new Error('No media in the selected folder');

  // Bind retries to the destination and exact content, independent of where
  // the source folder is mounted. No remote UUID directory is created.
  validateFiles(files);
  validateFiles(files.map(file => ({ ...file, path: convertedName(file.path) })));
  const id = createHash('sha256').update(JSON.stringify([config.operator?.storage, parent, files])).digest('hex');
  return { parent, path: 'import:' + id, id, local: { source, files, skipped } };
}
