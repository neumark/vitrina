// Builds a complete, local release from physical inventory plus Git-owned OKF ([VIT-24](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-24.md), [VIT-41](../tickets/VIT-41.md)).
import { spawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, readdir, lstat, realpath, mkdir, rm } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { key, urlKey, validate } from './core.mjs';
import { apache, context, eligible, parseHTML } from './sources.mjs';
import { storageFetch } from './webdav.mjs';
import { loadCatalog } from './catalog.mjs';
import { buildFolders } from './browse.mjs';
import { buildSuggestions, catalogFingerprint } from './suggestions.mjs';
import { buildFulltext } from './fulltext.mjs';
import { atomicJSON } from './node-tools.mjs';
import { loadOperatorConfig } from './operator.mjs';
import { readCommittedOKF } from './committed-okf.mjs';

const origin = 'https://inventory.invalid/';
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";

export function parseRsyncListing(output) {
  const paths = [];
  for (const line of output.split(/\r?\n/).filter(Boolean)) {
    if (/^(?:total size is|sent |received )/.test(line)) continue;
    const match = /^([dl-])[rwxstST-]{9}\s+\d+\s+\d{4}\/\d{2}\/\d{2}\s+\d{2}:\d{2}:\d{2}\s+(.+)$/.exec(line);
    if (!match) throw new Error('Unrecognized physical inventory listing');
    if (match[1] === 'l') throw new Error('Symlink in physical inventory');
    if (match[1] === 'd') continue;
    paths.push(key('/' + match[2]));
  }
  return paths;
}

function rsyncList(remote, port) {
  const [host, base, extra] = remote.split(':');
  if (extra || !/^[\w.-]+$/.test(host || '') || !/^[\w/.-]+$/.test(base || '') || base.startsWith('/') || base.split('/').some(part => part === '.' || part === '..'))
    throw new Error('Unsafe inventory remote');
  return new Promise((ok, no) => {
    const child = spawn('rsync', ['-r', '--list-only', '-e', `ssh -o BatchMode=yes -o ConnectTimeout=8 -p ${port}`, '--', host + ':' + quote(base.replace(/\/$/, '') + '/')], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000, shell: false });
    let output = '', stderr = '';
    child.stdout.on('data', chunk => { output += chunk; if (output.length > 10 * 1024 * 1024) child.kill(); });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', no);
    child.on('close', code => code === 0 && output.length <= 10 * 1024 * 1024 ? ok(parseRsyncListing(output)) : no(new Error('Physical inventory failed or exceeded its limit: ' + stderr.slice(0, 200))));
  });
}

export async function physicalInventory(config, instanceRoot) {
  const storage = config.operator?.storage;
  if (!storage) throw new Error('operator.storage is required for physical inventory');
  let paths;
  if (storage.type === 'rsync') paths = await rsyncList(storage.remote, storage.sshPort);
  else if (storage.type === 'webdav') {
    const fetcher = await storageFetch(storage, instanceRoot);
    const ctx = context({ ...config, libraryUrl: storage.url }, storage.url, fetcher);
    paths = (await apache({ id: 'storage', url: storage.url }, ctx)).files;
  } else {
    const root = resolve(instanceRoot, storage.root), info = await lstat(root);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Unsafe local inventory root');
    paths = [];
    async function walk(directory) {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isSymbolicLink()) throw new Error('Symlink in physical inventory');
        if (entry.isDirectory()) await walk(path);
        else if (entry.isFile()) paths.push(key('/' + relative(root, path).split(sep).join('/')));
      }
    }
    await walk(root);
  }
  const files = [...new Set(paths.filter(path => eligible(path, config)))].sort();
  if (files.length > (config.limits?.records || 50_000)) throw new Error('Physical inventory record limit exceeded');
  return files;
}

export async function buildIndex(configPath = 'config.json', out = 'dist/data', { dryRun = false, operatorConfig, committedOKF = false } = {}) {
  const absolute = resolve(configPath), instance = dirname(absolute);
  const { config: original } = await loadOperatorConfig(absolute, operatorConfig);
  const committed = committedOKF ? readCommittedOKF(instance) : null;
  const files = await physicalInventory(original, instance);
  const inventoryScannedAt = new Date().toISOString();
  const okf = committed && { okfCommit: committed.okfCommit, okfTree: committed.okfTree, inventoryScannedAt };
  const library = join(instance, 'library');
  let realLibrary;
  if (!committed) {
    const info = await lstat(library);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Unsafe OKF library root');
    try {
      await lstat(join(instance, '.git'));
      const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z', '--', 'library'], { cwd: instance }).toString().split('\0').filter(name => name.endsWith('.md'));
      if (untracked.length) throw new Error('Stage/review untracked OKF before indexing: ' + untracked.join(', '));
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    realLibrary = await realpath(library);
  }
  const metadataSchema = typeof original.metadataSchema === 'string'
    ? JSON.parse(await readFile(resolve(instance, original.metadataSchema), 'utf8'))
    : original.metadataSchema;
  const config = {
    ...original, site: { ...original.site, url: origin + 'vitrina/index.html' }, libraryUrl: origin,
    metadataSchema, directorySources: [
      { id: 'physical', type: 'json', url: origin + 'inventory.json' },
      { id: 'local-okf', type: 'okf', url: origin + 'index.md' },
    ],
    inventory: { op: 'join', base: 'physical', enrich: ['local-okf'] },
    descriptionSources: [
      { id: 'local-okf-descriptions', type: 'okf', url: origin + 'index.md' },
      { id: 'local-sidecars', type: 'sidecar', suffixes: ['.md'] },
    ],
  };
  delete config.catalogUrl;
  delete config.operator;
  const inventory = { version: 1, basePath: '/', files: files.map(path => ({ path })) };
  const fetcher = async url => {
    const path = urlKey(url, origin, origin);
    if (path === '/inventory.json') return new Response(JSON.stringify(inventory));
    if (committed) {
      const bytes = committed.read(path);
      return bytes === null ? new Response('missing', { status: 404 }) : new Response(bytes);
    }
    const local = join(library, path.slice(1));
    try {
      const file = await lstat(local);
      if (!file.isFile() || file.isSymbolicLink() || !(await realpath(local)).startsWith(realLibrary + sep)) throw new Error('Unsafe local OKF source');
      return new Response(await readFile(local));
    } catch (error) { if (error.code === 'ENOENT') return new Response('missing', { status: 404 }); throw error; }
  };
  let groups = [];
  const catalog = await loadCatalog(config, origin + 'vitrina/config.json', {
    fetcher, strict: true,
    onDirectory(source) {
      if (source.groups) groups = source.groups;
    },
  });
  if (catalog.items.length !== files.length) throw new Error('Physical inventory and catalog membership differ');
  const present = new Set(files);
  const missingEditions = groups.flatMap(group => group.members.filter(member => !present.has(member.path))
    .map(member => ({ id: group.id, path: member.path })));
  for (const { id, path } of missingEditions) catalog.diagnostics.push(`Object ${id}: edition missing from physical inventory: ${path}`);
  for (const item of catalog.items) if (item.description) {
    const doc = parseHTML(`<html><body>${item.description.html}</body></html>`);
    for (const element of doc.querySelectorAll('a[href],img[src]')) {
      const attribute = element.tagName.toLowerCase() === 'a' ? 'href' : 'src';
      const value = element.getAttribute(attribute);
      if (!value) continue;
      const url = new URL(value);
      if (url.origin === new URL(origin).origin) {
        if (attribute === 'src' && !files.includes(urlKey(url.href, origin, origin))) throw new Error('Description image absent from physical inventory');
        element.setAttribute(attribute, url.pathname + url.search + url.hash);
      } else if (attribute === 'src') throw new Error('External description image needs explicit localization');
    }
    item.description.html = doc.body.innerHTML;
    item.description.source = new URL(item.description.source).pathname;
  }
  validate('catalog', catalog);
  const hash = await catalogFingerprint(catalog, original);
  const provenance = { ...(okf ? { ...okf, dirtyOKF: committed.dirty } : {}), ...(missingEditions.length ? { missingEditions } : {}) };
  if (dryRun) return { dryRun: true, items: files.length, catalogHash: hash, paths: files, ...provenance };
  const output = resolve(out), id = randomUUID(), release = join(output, 'releases', id);
  const stagedConfig = join(dirname(output), 'config.json');
  const publicConfig = JSON.parse(await readFile(stagedConfig, 'utf8'));
  if (publicConfig.operator) throw new Error('Operator settings in staged browser config');
  const siteBase = original.site.basePath || new URL('.', original.site.url).pathname;
  const catalogUrl = new URL('data/current.json', new URL(siteBase, origin)).pathname;
  await mkdir(release, { recursive: true });
  try {
    await atomicJSON(join(release, 'catalog.json'), catalog);
    await atomicJSON(join(release, 'suggestions.json'), await buildSuggestions(catalog, original));
    const folders = buildFolders(catalog.items);
    await atomicJSON(join(release, 'browse.json'), { version: 1, catalogHash: hash, folders: [...folders.values()].map(folder => ({ path: folder.path, name: folder.name, count: folder.count, direct: folder.direct.map(item => item.path), children: [...folder.children] })) });
    const fullText = Boolean(original.fullText?.transcripts || okf);
    if (fullText) await buildFulltext(catalog, original, join(release, 'fulltext.sqlite'), okf, okf ? { groups, releaseId: id } : null);
    await atomicJSON(stagedConfig, { ...publicConfig, catalogUrl });
    await atomicJSON(join(output, 'current.json'), { version: 1,
      catalogUrl: `releases/${id}/catalog.json`, suggestionsUrl: `releases/${id}/suggestions.json`, browseUrl: `releases/${id}/browse.json`,
      ...(fullText ? { fullTextUrl: `releases/${id}/fulltext.sqlite` } : {}),
      ...(okf ? { okf, sqlite: { releaseId: id, catalogHash: hash } } : {}),
    });
    return { release: id, items: files.length, catalogHash: hash, fullText, ...provenance };
  } catch (error) { await rm(release, { recursive: true, force: true }); throw error; }
}
