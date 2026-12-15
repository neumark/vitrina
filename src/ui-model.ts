// Typed presentation rules for React views ([VIT-12](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-12.md), [VIT-13](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-13.md), [VIT-21](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-21.md)).
export interface Item {
  path: string;
  metadata: Record<string, unknown>;
  description?: { html: string; text: string; source: string };
}

export interface FullTextHit { path: string; kind: string; startMs: number | null; snippet: string }

export interface Config {
  uploads?: boolean;
  directorySources?: {type: string}[];
  site: { name: string; basePath?: string; caseCollection?: string; colors?: Record<string, string | Record<string, string>> };
  libraryUrl: string;
  catalogUrl?: string;
  fullText?: { transcripts: boolean };
  display?: { title?: string; summary?: string; tags?: string; filters?: string[]; sort?: string; browseDate?: string };
}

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
