// SQLite read model for edition groups and standalone files ([VIT-43](../tickets/VIT-43.md), [VIT-59](../tickets/VIT-59.md)).
import { buildFolders } from './browse.mjs';
import { matchQuery } from './fulltext-query.mjs';
import { kinds, kindSQL } from './kinds.mjs';

const parent = path => path.slice(0, path.lastIndexOf('/') + 1);
const text = value => Array.isArray(value) ? value.join(', ') : value == null ? '' : String(value);

export function writeObjects(db, catalog, groups, config, labels = new Map()) {
  db.exec(`CREATE TABLE objects(id INTEGER PRIMARY KEY, slug TEXT UNIQUE, path TEXT UNIQUE, folder TEXT NOT NULL, item TEXT NOT NULL, sort TEXT NOT NULL);
    CREATE TABLE members(path TEXT PRIMARY KEY, object_id INTEGER NOT NULL REFERENCES objects(id), label TEXT, position INTEGER NOT NULL);
    CREATE TABLE folders(path TEXT PRIMARY KEY, parent TEXT NOT NULL, name TEXT NOT NULL, count INTEGER NOT NULL);
    CREATE TABLE folder_labels(path TEXT PRIMARY KEY, title TEXT NOT NULL, about TEXT NOT NULL);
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
  const insertLabel = db.prepare('INSERT INTO folder_labels VALUES (?,?,?)');
  for (const folder of buildFolders(folderItems).values()) {
    const label = labels.get(folder.path);
    if (label) insertLabel.run(folder.path, label.title, label.about);
    insertFolder.run(folder.path, folder.path === '/' ? '' : parent(folder.path.slice(0, -1)), folder.name, folder.count);
  }
}

function objectItem(row) {
  const item = JSON.parse(row.item);
  return row.slug ? { ...item, objectId: row.slug, browseFolder: row.folder } : item;
}

const fold = value => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const COLLECTIONS = 48, SHOWN_ON_HOME = 6, TRANSCRIPT_LINES = 5000;

// Folder names, kinds and preview items for the collection views ([VIT-59](../tickets/VIT-59.md)).
function folderReader(rows) {
  // Releases built before folder labels existed fall back to the folder's own name.
  const labelled = rows("SELECT 1 AS found FROM sqlite_master WHERE type='table' AND name='folder_labels'").length > 0;
  const label = (path, name) => {
    const found = labelled ? rows('SELECT title,about FROM folder_labels WHERE path=?', path)[0] : undefined;
    return { title: found?.title || name, about: found?.about || '' };
  };
  const trail = path => {
    const result = [];
    for (let end = path.indexOf('/', 1); end > 0; end = path.indexOf('/', end + 1)) {
      const folder = path.slice(0, end + 1);
      result.push({ path: folder, title: label(folder, folder.slice(0, -1).split('/').pop()).title });
    }
    return result;
  };
  // Every folder path ends in "/", so the subtree is the range up to the next character, "0".
  const scope = (path, recursive) => recursive && path !== '/' ? ['o.folder>=? AND o.folder<?', [path, path.slice(0, -1) + '0']]
    : recursive ? ['1', []] : ['o.folder=?', [path]];
  const describe = (folder, recursive) => {
    const [where, bind] = scope(folder.path, recursive);
    const found = rows(`SELECT * FROM (SELECT o.slug,o.path,o.folder,o.item,o.sort,${kindSQL('o.path')} AS kind,
      count(*) OVER (PARTITION BY ${kindSQL('o.path')}) AS total,
      row_number() OVER (PARTITION BY ${kindSQL('o.path')} ORDER BY o.sort COLLATE NOCASE,o.path) AS position
      FROM objects o WHERE ${where}) WHERE position<=5 ORDER BY position,path`, ...bind);
    const tally = {};
    for (const kind of kinds) { const row = found.find(candidate => candidate.kind === kind); if (row) tally[kind] = row.total; }
    const items = found.sort((a, b) => a.position - b.position || kinds.indexOf(a.kind) - kinds.indexOf(b.kind)).slice(0, 6)
      .map(row => { const { description, provenance, ...item } = objectItem(row); return item; });
    return { ...folder, ...label(folder.path, folder.name), kinds: tally, items };
  };
  return { label, trail, describe };
}

function collectionsPage(rows, request) {
  const { label, describe } = folderReader(rows);
  const direct = rows('SELECT f.path,f.name,count(*) AS count FROM objects o JOIN folders f ON f.path=o.folder GROUP BY f.path ORDER BY f.path');
  const loose = direct.find(folder => folder.path === '/')?.count || 0;
  const wanted = fold(String(request.query || '').trim().slice(0, 200));
  const top = path => path.slice(0, path.indexOf('/', 1) + 1);
  const roots = new Map(rows("SELECT path,name,count FROM folders WHERE parent='/'").map(root => [root.path, { ...root, ...label(root.path, root.name) }]));
  const nested = new Set(direct.filter(folder => folder.path !== top(folder.path)).map(folder => top(folder.path)));
  const found = direct.filter(folder => folder.path !== '/').filter(folder => !wanted ||
    [folder.name, label(folder.path, folder.name).title, roots.get(top(folder.path)).title].some(value => fold(value).includes(wanted)));
  // Collections that stand alone at the top level share one closing group.
  const groupOf = folder => nested.has(top(folder.path)) ? top(folder.path) : '/';
  found.sort((a, b) => Number(groupOf(a) === '/') - Number(groupOf(b) === '/'));
  const pages = Math.max(1, Math.ceil(found.length / COLLECTIONS)), page = Math.max(1, Math.min(pages, request.page || 1));
  const groups = new Map();
  for (const folder of found.slice((page - 1) * COLLECTIONS, page * COLLECTIONS)) {
    const key = groupOf(folder);
    if (!groups.has(key)) groups.set(key, { ...(roots.get(key) || { path: '/', title: '', count: 0 }), collections: [] });
    groups.get(key).collections.push(describe(folder, false));
  }
  return { groups: [...groups.values()], total: found.length, page, pages, loose };
}

function rankedFolders(rows) {
  return rows(`SELECT f.path,f.name,count(*) AS count,count(DISTINCT ${kindSQL('o.path')}) AS variety
    FROM objects o JOIN folders f ON f.path=o.folder GROUP BY f.path ORDER BY variety DESC,f.path`);
}

// Only send collection summaries to the admin, never individual files or descriptions.
export function caseOptions(db, offset, path) {
  const rows = (sql, ...bind) => db.prepare(sql).all(...bind);
  const folders = rankedFolders(rows).filter(folder => folder.path !== '/' && (!path || folder.path === path));
  const { label } = folderReader(rows);
  const types = db.prepare(`SELECT DISTINCT ${kindSQL('path')} AS kind FROM objects WHERE folder=?`);
  const collections = folders.slice(offset, offset + 48).map(({ path, name, count }) => ({
    path, title: label(path, name).title, count, kinds: types.all(path).map(row => row.kind),
  }));
  return { collections, total: folders.length };
}

function homePage(rows, caseCollection) {
  const { describe } = folderReader(rows);
  const direct = rankedFolders(rows);
  const collections = direct.filter(folder => folder.path !== '/');
  // A library without folders still has something to put on show.
  const shown = collections.length ? collections : direct;
  const first = shown.slice(0, SHOWN_ON_HOME);
  // Keep the shelves in their usual order, even for a pick beyond the first six.
  const pick = collections.find(folder => folder.path === caseCollection);
  if (pick && !first.includes(pick)) first.push(pick);
  return { collections: first.map(({ variety, ...folder }) => describe(folder, false)), total: collections.length };
}

function transcript(rows, path) {
  const lines = [];
  let chunk = 0;
  for (const row of rows("SELECT start_ms AS startMs,text FROM passages WHERE path=? AND kind='transcript' ORDER BY id LIMIT ?", path, TRANSCRIPT_LINES)) {
    const previous = lines.at(-1);
    // The index cuts long paragraphs every 600 characters; put them back together.
    if (previous && chunk === 600 && previous.startMs === row.startMs) previous.text += row.text;
    else lines.push({ startMs: row.startMs, text: row.startMs === null ? row.text : row.text.replace(/^(?:\d{1,2}:)?\d{1,2}:\d{2}(?:\.\d+)?\s+/, '') });
    chunk = row.text.length;
  }
  return lines.some(line => line.startMs !== null) ? lines : [];
}

const browseOrder = 'sort COLLATE NOCASE, path';

function collectionSequence(rows, row) {
  // Only rank identifiers; large item descriptions stay out of the window.
  const [result] = rows(`WITH sequence AS (
    SELECT id, lag(id) OVER ordered AS previous, lead(id) OVER ordered AS next,
      row_number() OVER ordered AS position, count(*) OVER () AS total
    FROM objects WHERE folder=? WINDOW ordered AS (ORDER BY ${browseOrder})
  )
  SELECT s.position, s.total, p.slug AS previousId, p.path AS previousPath,
    n.slug AS nextId, n.path AS nextPath
  FROM sequence s LEFT JOIN objects p ON p.id=s.previous
    LEFT JOIN objects n ON n.id=s.next WHERE s.id=?`, row.folder, row.id);
  if (result.total === 1) return undefined;
  return {
    position: result.position, total: result.total,
    previous: result.previousPath && { path: result.previousPath, objectId: result.previousId },
    next: result.nextPath && { path: result.nextPath, objectId: result.nextId },
  };
}

export function queryObjects(db, request, config = {}) {
  const rows = (sql, ...bind) => db.exec({ sql, bind, rowMode: 'object', returnValue: 'resultRows' });
  if (request.kind === 'collections') return collectionsPage(rows, request);
  if (request.kind === 'home') return homePage(rows, request.caseCollection);
  if (request.kind === 'transcript') return transcript(rows, request.path);
  const { label, trail, describe } = folderReader(rows);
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
    return { ...item, path: selected?.path || item.path, trail: trail(row.folder),
      sequence: collectionSequence(rows, row), ...(item.objectId ? { editions: members } : {}) };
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
  // Spoken words live in transcript passages; everything else is written ([VIT-64](../tickets/VIT-64.md)).
  const passageKind = request.within === 'spoken' ? " AND p.kind='transcript'" : request.within === 'written' ? " AND p.kind<>'transcript'" : '';
  if (match) {
    const passage = `SELECT m.object_id FROM passages_fts JOIN passages p ON p.id=passages_fts.rowid JOIN members m ON m.path=p.path WHERE passages_fts MATCH ?${passageKind}`;
    where.push(`o.id IN (${request.within === 'spoken' ? '' : 'SELECT rowid FROM object_search WHERE object_search MATCH ? UNION '}${passage})`);
    values.push(...(request.within === 'spoken' ? [match] : [match, match]));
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
  const tally = {};
  const counted = rows(`SELECT ${kindSQL('o.path')} AS kind,count(*) AS total FROM objects o${where.length ? ' WHERE ' + where.join(' AND ') : ''} GROUP BY 1`, ...values);
  for (const kind of kinds) { const row = counted.find(candidate => candidate.kind === kind); if (row) tally[kind] = row.total; }
  if (kinds.includes(request.type)) { where.push(`${kindSQL('o.path')}=?`); values.push(request.type); }
  const criteria = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const total = rows('SELECT count(*) total FROM objects o' + criteria, ...values)[0].total;
  const pages = Math.max(1, Math.ceil(total / 24)), page = Math.max(1, Math.min(pages, request.page || 1));
  const folderCount = folder ? rows('SELECT count(*) count FROM folders WHERE parent=?', folder.path)[0].count : 0;
  const folderPages = Math.max(1, Math.ceil(folderCount / 24));
  const folderPage = Math.max(1, Math.min(folderPages, request.folderPage || 1));
  const children = folder ? rows('SELECT path,name,count FROM folders WHERE parent=? ORDER BY name LIMIT 24 OFFSET ?', folder.path, (folderPage - 1) * 24).map(child => describe(child, true)) : [];
  const items = rows('SELECT o.* FROM objects o' + criteria + ` ORDER BY ${browseOrder} LIMIT 24 OFFSET ?`, ...values, (page - 1) * 24);
  const snippets = new Map();
  if (match && items.length) {
    const hits = rows(`SELECT m.object_id AS id,p.path,p.kind,p.start_ms AS startMs,
      snippet(passages_fts,0,char(2),char(3),'…',12) AS snippet
      FROM passages_fts JOIN passages p ON p.id=passages_fts.rowid JOIN members m ON m.path=p.path
      WHERE passages_fts MATCH ?${passageKind} AND m.object_id IN (${items.map(() => '?').join(',')})
      ORDER BY bm25(passages_fts) LIMIT 200`, match, ...items.map(item => item.id));
    for (const { id, ...hit } of hits) if (!snippets.has(id)) snippets.set(id, hit);
  }
  return {
    items: items.map(row => ({ ...objectItem(row), folderTitle: label(row.folder, '').title, ...(snippets.has(row.id) ? { hit: snippets.get(row.id) } : {}) })),
    folders: children, folder: folder ? { ...folder, ...label(folder.path, folder.name) } : undefined, trail: folder ? trail(folder.path) : [], kinds: tally, total, page, pages, folderPage, folderPages, facets,
  };
}
