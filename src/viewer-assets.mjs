// Shared release asset inventory ([VIT-42](../tickets/VIT-42.md)).
export const viewerSchemas = ['catalog-pointer', 'catalog', 'config', 'descriptions', 'directory', 'metadata', 'snapshot']
  .map(name => `schemas/${name}.schema.json`);

export const viewerFiles = [
  'app.js', 'fulltext-worker.js', 'sqlite3.wasm', 'sqlite3.LICENSE.md', 'style.css',
  'favicon-16.png', 'favicon-32.png', 'apple-touch-icon.png',
];

export const viewerArchiveFiles = [...viewerFiles, ...viewerSchemas, 'index.html'];
