// Typed presentation rules for React views ([VIT-12](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-12.md), [VIT-13](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-13.md), [VIT-21](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-21.md)).
export interface Item {
  path: string;
  metadata: Record<string, unknown>;
  description?: { html: string; text: string; source: string };
}

export interface Catalog {
  items: Item[];
  builtAt: string;
  diagnostics: string[];
  sources?: { id: string; load?: string; retrievedAt?: string }[];
  suggestionsUrl?: string;
  fullTextUrl?: string;
}

export interface FullTextHit { path: string; kind: string; startMs: number | null; snippet: string }

export interface SuggestionIndex {
  version: number;
  catalogHash: string;
  entries: [string, string][];
  terms: [string, [number, number][]][];
}

export interface Config {
  site: { name: string; colors?: Record<string, string | Record<string, string>> };
  libraryUrl: string;
  catalogUrl?: string;
  fullText?: { transcripts: boolean };
  display?: { title?: string; summary?: string; tags?: string; filters?: string[]; sort?: string; browseDate?: string };
}

export const PAGE_SIZE = 24;
export const itemHref = (path: string) => '#/file?path=' + encodeURIComponent(path);

export function route(hash: string): { pathname: string; params: URLSearchParams } {
  const [pathname, query = ''] = hash.replace(/^#/, '').split('?');
  return { pathname: pathname || '/', params: new URLSearchParams(query) };
}

export function text(value: unknown): string {
  return Array.isArray(value) ? value.join(', ') : value == null ? '' : String(value);
}

export function title(item: Item, config: Config): string {
  return text(item.metadata[config.display?.title || 'title']) || item.path.split('/').pop() || item.path;
}

export function filterItems(items: Item[], params: URLSearchParams, config: Config): Item[] {
  const query = (params.get('q') || '').toLocaleLowerCase();
  const fields = config.display?.filters || [];
  const result = items.filter(item => {
    if (query && !`${item.path} ${Object.values(item.metadata).map(text).join(' ')} ${item.description?.text || ''}`.toLocaleLowerCase().includes(query)) return false;
    return fields.every(field => {
      const wanted = params.get('f:' + field), value = item.metadata[field];
      return !wanted || (Array.isArray(value) ? value.includes(wanted) : text(value) === wanted);
    });
  });
  if (config.display?.sort) {
    const sort = config.display.sort;
    result.sort((a, b) => text(a.metadata[sort]).localeCompare(text(b.metadata[sort])) || a.path.localeCompare(b.path));
  }
  return result;
}
