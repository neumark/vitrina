// SQLite read model for edition groups and standalone files ([VIT-43](../tickets/VIT-43.md)).
import { buildFolders } from './browse.mjs';
import { matchQuery } from './fulltext-query.mjs';

const parent = path => path.slice(0, path.lastIndexOf('/') + 1);
const text = value => Array.isArray(value) ? value.join(', ') : value == null ? '' : String(value);

export function writeObjects(db, catalog, groups, config) {
  db.exec(`CREATE TABLE objects(id INTEGER PRIMARY KEY, slug TEXT UNIQUE, path TEXT UNIQUE, folder TEXT NOT NULL, item TEXT NOT NULL, sort TEXT NOT NULL);
    CREATE TABLE members(path TEXT PRIMARY KEY, object_id INTEGER NOT NULL REFERENCES objects(id), label TEXT, position INTEGER NOT NULL);
    CREATE TABLE folders(path TEXT PRIMARY KEY, parent TEXT NOT NULL, name TEXT NOT NULL, count INTEGER NOT NULL);
    CREATE INDEX object_folder ON objects(folder, sort, path);
    CREATE INDEX member_object ON members(object_id, position);
    CREATE INDEX folder_parent ON folders(parent, name);
    CREATE VIRTUAL TABLE object_search USING fts5(value, tokenize='unicode61 remove_diacritics 2');`);
  const insertObject = db.prepare('INSERT INTO objects(slug,path,folder,item,sort) VALUES (?,?,?,?,?)');
  const insertMember = db.prepare('INSERT INTO members VALUES (?,?,?,?)');
  const insertFTS = db.prepare('INSERT INTO object_search(rowid,value) VALUES (?,?)');
  const insertFolder = db.prepare('INSERT INTO folders VALUES (?,?,?,?)');
  const files = new Map(catalog.items.map(item => [item.path, item]));
  const claimed = new Set(), folderItems = [];
  function add(item, id, declared, members) {
    const order = config.display?.sort ? text(item.metadata[config.display.sort]) : '';
    const { lastInsertRowid: row } = insertObject.run(id, item.path, parent(declared), JSON.stringify(item), order);
    const paths = members.map(({ path }) => path).join(' ');
    const description = String(item.description?.text || '').split(/(?:^|\n)\s*Transcript\s*\n/i)[0];
    insertFTS.run(row, [paths, ...Object.values(item.metadata).map(text), description].join(' '));
    members.forEach(({ path, label }, position) => insertMember.run(path, row, label ?? null, position));
    folderItems.push({ path: declared });
  }
  for (const group of groups) {
    for (const { path } of group.members) {
      if (claimed.has(path)) throw new Error('File is claimed by multiple objects: ' + path);
      claimed.add(path);
    }
    const members = group.members.filter(({ path }) => files.has(path));
    if (members.length) add(files.get(members[0].path), group.id, group.members[0].path, members);
  }
  for (const item of catalog.items) if (!claimed.has(item.path)) add(item, null, item.path, [{ path: item.path }]);
  for (const folder of buildFolders(folderItems).values()) {
    insertFolder.run(folder.path, folder.path === '/' ? '' : parent(folder.path.slice(0, -1)), folder.name, folder.count);
  }
}

function objectItem(row) {
  const item = JSON.parse(row.item);
  return row.slug ? { ...item, objectId: row.slug, browseFolder: row.folder } : item;
}

export function queryObjects(db, request, config = {}) {
  const rows = (sql, ...bind) => db.exec({ sql, bind, rowMode: 'object', returnValue: 'resultRows' });
  // Whole-release membership and scoped typeahead ([VIT-50](../tickets/VIT-50.md), [VIT-48](../tickets/VIT-48.md)).
  if (request.kind === 'known') {
    if (!request.paths.length || request.paths.length > 200) throw new Error('Invalid membership page');
    const marks = request.paths.map(() => '?').join(',');
    return rows(`SELECT path FROM members WHERE path IN (${marks}) UNION ALL SELECT path FROM folders WHERE path IN (${marks})`,
      ...request.paths, ...request.paths).map(row => row.path);
  }
  if (request.kind === 'suggest') {
    const query = matchQuery(request.query);
    return !query ? [] : rows(`SELECT o.* FROM object_search JOIN objects o ON o.id=object_search.rowid
      WHERE object_search MATCH ? AND substr(o.folder,1,length(?))=? ORDER BY rank LIMIT 8`,
      query + '*', request.folder, request.folder).map(objectItem);
  }
  if (request.kind === 'info') return rows("SELECT key,value FROM meta WHERE key IN ('okfCommit','okfTree','inventoryScannedAt')").reduce((result, row) => ({ ...result, [row.key]: row.value }), {});
  if (request.kind === 'file' || request.kind === 'object') {
    const row = request.kind === 'file'
      ? rows('SELECT o.* FROM members m JOIN objects o ON o.id=m.object_id WHERE m.path=?', request.key)[0]
      : rows('SELECT * FROM objects WHERE slug=?', request.key)[0];
    if (!row) return null;
    const item = objectItem(row);
    const members = rows('SELECT path,label FROM members WHERE object_id=? ORDER BY position', row.id);
    const selected = members.find(member => member.path === request.edition || member.path === request.key);
    return { ...item, path: selected?.path || item.path, ...(item.objectId ? { editions: members } : {}) };
  }
  if (request.kind !== 'page') throw new Error('Unknown catalog query');
  const where = [], values = [];
  const folder = request.folder === null ? null : rows('SELECT * FROM folders WHERE path=?', request.folder)[0];
  if (request.folder !== null && !folder) return { missingFolder: true };
  if (folder) {
    where.push(request.recursive ? 'substr(o.folder, 1, length(?))=?' : 'o.folder=?');
    if (request.recursive) values.push(folder.path);
    values.push(folder.path);
  }
  const match = matchQuery(request.query);
  if (match) {
    where.push('o.id IN (SELECT rowid FROM object_search WHERE object_search MATCH ? UNION SELECT m.object_id FROM passages_fts JOIN passages p ON p.id=passages_fts.rowid JOIN members m ON m.path=p.path WHERE passages_fts MATCH ?)');
    values.push(match, match);
  } else if (request.query) {
    where.push('instr(lower(o.path), lower(?)) > 0');
    values.push(request.query);
  }
  const scope = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const facets = Object.create(null);
  for (const field of config.display?.filters || []) {
    facets[field] = rows(`SELECT DISTINCT CAST(f.value AS TEXT) value FROM objects o
      JOIN json_each(o.item, '$.metadata') m JOIN json_each(CASE WHEN m.type='array' THEN m.value ELSE json_array(m.value) END) f
      ${scope}${scope ? ' AND' : ' WHERE'} m.key=? AND f.value IS NOT NULL ORDER BY value LIMIT 100`, ...values, field).map(row => row.value);
  }
  for (const [field, wanted] of request.filters) {
    if (!wanted || !Object.hasOwn(facets, field)) continue;
    where.push(`EXISTS(SELECT 1 FROM json_each(o.item,'$.metadata') m
      JOIN json_each(CASE WHEN m.type='array' THEN m.value ELSE json_array(m.value) END) f WHERE m.key=? AND CAST(f.value AS TEXT)=?)`);
    values.push(field, wanted);
  }
  const criteria = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const total = rows('SELECT count(*) total FROM objects o' + criteria, ...values)[0].total;
  const pages = Math.max(1, Math.ceil(total / 24)), page = Math.max(1, Math.min(pages, request.page || 1));
  const folderCount = folder ? rows('SELECT count(*) count FROM folders WHERE parent=?', folder.path)[0].count : 0;
  const folderPages = Math.max(1, Math.ceil(folderCount / 24));
  const folderPage = Math.max(1, Math.min(folderPages, request.folderPage || 1));
  const children = folder ? rows('SELECT path,name,count FROM folders WHERE parent=? ORDER BY name LIMIT 24 OFFSET ?', folder.path, (folderPage - 1) * 24) : [];
  const items = rows('SELECT o.* FROM objects o' + criteria + ' ORDER BY o.sort COLLATE NOCASE,o.path LIMIT 24 OFFSET ?', ...values, (page - 1) * 24);
  const snippets = new Map();
  if (match && items.length) {
    const hits = rows(`SELECT m.object_id AS id,p.path,p.kind,p.start_ms AS startMs,
      snippet(passages_fts,0,'','','…',12) AS snippet
      FROM passages_fts JOIN passages p ON p.id=passages_fts.rowid JOIN members m ON m.path=p.path
      WHERE passages_fts MATCH ? AND m.object_id IN (${items.map(() => '?').join(',')})
      ORDER BY bm25(passages_fts) LIMIT 200`, match, ...items.map(item => item.id));
    for (const { id, ...hit } of hits) if (!snippets.has(id)) snippets.set(id, hit);
  }
  return {
    items: items.map(row => ({ ...objectItem(row), ...(snippets.has(row.id) ? { hit: snippets.get(row.id) } : {}) })),
    folders: children, folder, total, page, pages, folderPage, folderPages, facets,
  };
}
