// Bounded, release-bound prefix suggestions ([VIT-13](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-13.md)).
const normalize = value => String(value).normalize('NFKC').toLocaleLowerCase();
const tokens = value => normalize(value).match(/[\p{L}\p{N}]+/gu) || [];

export async function catalogFingerprint(catalog, config) {
  const bytes = new TextEncoder().encode(JSON.stringify({ version: catalog.version, builtAt: catalog.builtAt, items: catalog.items, display: config.display }));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function buildSuggestions(catalog, config) {
  const terms = new Map(), entries = [], seen = new Set();
  for (const item of catalog.items) {
    const path = item.path;
    if (seen.has(path)) throw new Error('Duplicate suggestion path');
    seen.add(path);
    const label = String(item.metadata[config.display?.title || 'title'] || path.split('/').pop());
    const id = entries.length;
    entries.push([path, label]);
    const add = (value, weight) => {
      for (const token of tokens(value)) {
        if (!terms.has(token)) terms.set(token, new Map());
        const posting = terms.get(token);
        posting.set(id, Math.max(posting.get(id) || 0, weight));
      }
    };
    add(path.split('/').pop(), 4);
    add(label, 5);
    add(path.split('/').slice(1, -1).join(' '), 2);
    const tags = item.metadata[config.display?.tags || 'tags'];
    if (Array.isArray(tags)) for (const tag of tags) if (typeof tag === 'string') add(tag, 3);
    const date = config.display?.browseDate && item.metadata[config.display.browseDate];
    if (typeof date === 'string' && /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(date)) {
      add(date, 1);
      for (const part of [date.slice(0, 4), date.slice(0, 7), date].filter(Boolean)) {
        if (!terms.has(part)) terms.set(part, new Map());
        terms.get(part).set(id, 1);
      }
    }
  }
  return {
    version: 1,
    catalogHash: await catalogFingerprint(catalog, config),
    entries,
    terms: [...terms].sort(([a], [b]) => a.localeCompare(b)).map(([token, posting]) => [token, [...posting]]),
  };
}

export async function validateSuggestions(index, catalog, config) {
  if (index?.version !== 1 || index.catalogHash !== await catalogFingerprint(catalog, config) || !Array.isArray(index.terms) || !Array.isArray(index.entries) || index.entries.length !== catalog.items.length)
    throw new Error('Suggestion index does not match the catalog');
  for (const [id, entry] of index.entries.entries())
    if (!Array.isArray(entry) || entry[0] !== catalog.items[id].path || typeof entry[1] !== 'string') throw new Error('Invalid suggestion entry');
  for (const row of index.terms) {
    if (!Array.isArray(row)) throw new Error('Invalid suggestion term');
    const [term, postings] = row;
    if (typeof term !== 'string' || !Array.isArray(postings)) throw new Error('Invalid suggestion term');
    for (const posting of postings) {
      if (!Array.isArray(posting)) throw new Error('Invalid suggestion posting');
      const [id, weight] = posting;
      if (!Number.isInteger(id) || id < 0 || id >= index.entries.length || !Number.isInteger(weight) || weight < 1 || weight > 5)
        throw new Error('Invalid suggestion posting');
    }
  }
  return index;
}

export function suggest(index, query, limit = 8) {
  const parts = tokens(query);
  if (!parts.length) return [];
  const [last] = parts.slice(-1), exact = parts.slice(0, -1);
  const scores = new Map(), matched = new Map();
  for (const [term, postings] of index.terms) {
    if (!term.startsWith(last) && !exact.includes(term)) continue;
    for (const [id, weight] of postings) {
      if (!index.entries[id]) continue;
      if (!matched.has(id)) matched.set(id, new Set());
      matched.get(id).add(term.startsWith(last) ? last : term);
      scores.set(id, (scores.get(id) || 0) + weight + (term === last ? 2 : 0));
    }
  }
  return [...scores].filter(([id]) => exact.every(term => matched.get(id)?.has(term)) && matched.get(id)?.has(last))
    .sort(([a, x], [b, y]) => y - x || index.entries[a][0].localeCompare(index.entries[b][0]))
    .slice(0, Math.max(0, Math.min(20, limit)))
    .map(([id]) => ({ path: index.entries[id][0], label: index.entries[id][1] }));
}
