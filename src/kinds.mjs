// Groups file extensions into the kinds visitors recognise ([VIT-59](../tickets/VIT-59.md)).
const extensions = {
  video: ['mp4', 'm4v', 'webm', 'mov', 'mkv', 'avi'],
  photo: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic', 'heif'],
  audio: ['mp3', 'm4a', 'ogg', 'wav', 'flac'],
  tree: ['ged'],
};

/** Every kind, in display order. Anything unrecognised is a document. */
export const kinds = [...Object.keys(extensions), 'document'];

export const extensionOf = path => /\.([^./]+)$/.exec(path)?.[1].toLowerCase() || '';

export const kindOf = path => Object.keys(extensions).find(kind => extensions[kind].includes(extensionOf(path))) || 'document';

/** A constant SQL expression equivalent to kindOf; column is never user input. */
export const kindSQL = column => `CASE ${Object.entries(extensions).map(([kind, list]) =>
  `WHEN ${list.map(extension => `${column} LIKE '%.${extension}'`).join(' OR ')} THEN '${kind}'`).join(' ')} ELSE 'document' END`;
