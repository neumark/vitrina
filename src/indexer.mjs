// Builds a complete, local release from physical inventory plus Git-owned OKF ([VIT-24](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-24.md), [VIT-41](../tickets/VIT-41.md)).
import { spawn } from 'node:child_process';
import { checkGenericSshHost } from './ssh-host.mjs';
import { randomUUID } from 'node:crypto';
import { readFile, readdir, lstat, mkdir, rm } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { key, urlKey, validate } from './core.mjs';
import { apache, context, eligible, parseHTML } from './sources.mjs';
import { storageFetch } from './webdav.mjs';
import { withBoxConnection } from './storagebox.mjs';
import { loadCatalog } from './catalog.mjs';
import { buildFolders } from './browse.mjs';
import { buildSuggestions, catalogFingerprint } from './suggestions.mjs';
import { buildFulltext } from './fulltext.mjs';
import { atomicJSON } from './node-tools.mjs';
import { loadOperatorConfig } from './operator.mjs';
import { readCommittedOKF } from './committed-okf.mjs';
import { folderLabels } from './folder-labels.mjs';

const origin = 'https://inventory.invalid/';

export function parseRsyncListing(output, queue = false) {
  const paths = [];
  for (const line of output.split(/\r?\n/).filter(Boolean)) {
    if (/^(?:total size is|sent |received )/.test(line)) continue;
    const match = /^([dl-])[rwxstST-]{9}\s+[\d,]+\s+\d{4}\/\d{2}\/\d{2}\s+\d{2}:\d{2}:\d{2} (.+)$/.exec(line);
    if (!match) throw new Error('Unrecognized physical inventory listing');
    if (!queue && match[2].split('/').includes('incoming')) continue;
    if (match[1] === 'l') throw new Error('Symlink in physical inventory');
    if (match[1] === 'd' && (!queue || match[2] === '.')) continue;
    paths.push(key('/' + match[2]) + (match[1] === 'd' ? '/' : ''));
  }
  return paths;
}

export function rsyncRoot(remote) {
  const [host, base, extra] = remote.split(':');
  if (extra !== undefined || !/^\w[\w.-]*$/.test(host || '') || !/^[\w/.-]+$/.test(base || '') || base.startsWith('/') || base.split('/').some(part => part === '.' || part === '..'))
    throw new Error('Unsafe inventory remote');
  return host + ':' + base.replace(/\/$/, '') + '/';
}

export function rsyncConnection(storage) {
  const source = rsyncRoot(storage.remote);
  checkGenericSshHost(source.split(':')[0]);
  return {
    source,
    ssh: `ssh -o BatchMode=yes -o ConnectTimeout=8 -p ${storage.sshPort}`,
  };
}

export async function rsyncList(remote, port, queue = false) {
  return listConnection(rsyncConnection({ remote, sshPort: port }), queue);
}

export async function listConnection({ source, ssh }, queue = false) {
  const listing = await new Promise((ok, no) => {
    const child = spawn('rsync', ['-rl', ...(queue ? [] : ['--exclude=incoming/']), '--list-only', '-e', ssh, '--', source], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000, shell: false });
    child.stdout.setEncoding('utf8');
    let output = '', stderr = '';
    child.stdout.on('data', chunk => { output += chunk; if (output.length > 10 * 1024 * 1024) child.kill(); });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', no);
    child.on('close', code => code === 0 && output.length <= 10 * 1024 * 1024 ? ok(output) : no(new Error(
      source === 'vitrina-subvolume:' ? 'Storage Box inventory failed; check the host key, subvolume key and rsync access'
        : 'Physical inventory failed or exceeded its limit: ' + stderr.slice(0, 200))));
  });
  return parseRsyncListing(listing, queue);
}

export async function physicalInventory(config, instanceRoot) {
  const storage = config.operator?.storage;
  if (!storage) throw new Error('operator.storage is required for physical inventory');
  let paths;
  if (storage.type === 'storagebox') paths = await withBoxConnection(storage, instanceRoot, connection => listConnection(connection));
  else if (storage.type === 'rsync') paths = await rsyncList(storage.remote, storage.sshPort);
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
        if (entry.name === 'incoming') continue;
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

export async function buildIndex(configPath = 'config.json', out = 'dist/data', { dryRun = false, operatorConfig, committedOKF = true, requiredPaths = [] } = {}) {
  const absolute = resolve(configPath), instance = dirname(absolute);
  const { config: original } = await loadOperatorConfig(absolute, operatorConfig);
  // Every new release binds the published Markdown and search model ([VIT-47](../tickets/VIT-47.md)).
  if (!committedOKF) throw new Error('Indexing requires committed OKF');
  const committed = readCommittedOKF(instance);
  const files = await physicalInventory(original, instance);
  const inventoryScannedAt = new Date().toISOString();
  const okf = { okfCommit: committed.okfCommit, okfTree: committed.okfTree, inventoryScannedAt };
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
    const bytes = committed.read(path);
    return bytes === null ? new Response('missing', { status: 404 }) : new Response(bytes);
  };
  let groups = [];
  const catalog = await loadCatalog(config, origin + 'vitrina/config.json', {
    fetcher, strict: true,
    onDirectory(source) {
      if (source.groups) groups = source.groups;
    },
  });
  if (catalog.items.length !== files.length) throw new Error('Physical inventory and catalog membership differ');
  if (requiredPaths.length) {
    const indexed = new Set(catalog.items.map(item => item.path));
    for (const path of requiredPaths) if (!indexed.has(path)) throw new Error('Missing incoming media in catalog: ' + path);
  }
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
  const provenance = { ...okf, dirtyOKF: committed.dirty, ...(missingEditions.length ? { missingEditions } : {}) };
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
    await buildFulltext(catalog, original, join(release, 'fulltext.sqlite'), okf, { groups, releaseId: id, labels: folderLabels(committed) });
    // Refresh reuses the staged viewer archive, but the opening collection
    // belongs to the instance and can change between catalog builds.
    const site = { ...publicConfig.site };
    if (original.site.caseCollection) site.caseCollection = original.site.caseCollection;
    else delete site.caseCollection;
    await atomicJSON(stagedConfig, { ...publicConfig, site, catalogUrl });
    await atomicJSON(join(output, 'current.json'), { version: 1,
      catalogUrl: `releases/${id}/catalog.json`, suggestionsUrl: `releases/${id}/suggestions.json`, browseUrl: `releases/${id}/browse.json`,
      fullTextUrl: `releases/${id}/fulltext.sqlite`,
      okf, sqlite: { releaseId: id, catalogHash: hash },
    });
    return { release: id, items: files.length, catalogHash: hash, fullText: true, ...provenance };
  } catch (error) { await rm(release, { recursive: true, force: true }); throw error; }
}
