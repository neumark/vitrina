// Derives literal folders from complete canonical file paths ([VIT-18](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-18.md)).
export const folderHref = path => '#/browse?path=' + encodeURIComponent(path);

export function buildFolders(items) {
  const folders = new Map([['/', { path: '/', name: 'Library', children: new Set(), direct: [], count: 0 }]]);
  const seen = new Set();
  for (const item of items) {
    if (seen.has(item.path)) continue;
    seen.add(item.path);
    const parts = item.path.slice(1).split('/'), filename = parts.pop();
    if (!filename) continue;
    let parent = '/';
    folders.get(parent).count++;
    for (const part of parts) {
      const path = parent + part + '/';
      if (!folders.has(path)) folders.set(path, { path, name: part, children: new Set(), direct: [], count: 0 });
      folders.get(parent).children.add(path);
      folders.get(path).count++;
      parent = path;
    }
    folders.get(parent).direct.push(item);
  }
  return folders;
}

export function breadcrumbs(path, isFile = false) {
  const parts = path.split('/').filter(Boolean);
  const result = [{ name: 'Library', path: '/' }];
  let current = '/';
  for (const [index, part] of parts.entries()) {
    if (isFile && index === parts.length - 1) result.push({ name: part, path: null });
    else { current += part + '/'; result.push({ name: part, path: current }); }
  }
  return result;
}
