// Applies ignored machine-local operator settings without changing browser config ([VIT-27](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-27.md)).
import { readFile, lstat } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { checkConfig } from './core.mjs';

export async function loadOperatorConfig(configPath, overridePath) {
  const absolute = resolve(configPath), root = dirname(absolute);
  const config = checkConfig(JSON.parse(await readFile(absolute, 'utf8')));
  const file = overridePath ? resolve(overridePath) : join(root, '.vitrina/operator.json');
  if (extname(file) !== '.json') throw new Error('Operator override must be a JSON file');
  let override;
  try {
    const info = await lstat(file);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 64 * 1024) throw new Error('Unsafe operator override');
    override = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' && !overridePath) return { config, root };
    throw error;
  }
  if (!override || typeof override !== 'object' || Array.isArray(override) || Object.keys(override).some(key => !['storage', 'agentHarness'].includes(key)))
    throw new Error('Operator override may contain only storage and agentHarness');
  return { config: checkConfig({ ...config, operator: { ...config.operator, ...override } }), root, baseStorage: config.operator?.storage };
}
