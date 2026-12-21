// Browser-side connection to the primary SQLite catalog ([VIT-43](../tickets/VIT-43.md), [VIT-59](../tickets/VIT-59.md)).
import type { Config, FullTextHit, Item } from '../src/ui-model.ts';

export type ItemTarget = { path: string; objectId?: string | null };
type Sequence = { position: number; total: number; previous: ItemTarget | null; next: ItemTarget | null };
export type IndexedItem = Item & { objectId?: string; browseFolder?: string; editions?: { path: string; label?: string }[]; hit?: FullTextHit; trail?: Trail; folderTitle?: string; sequence?: Sequence };
export type Kind = 'video' | 'photo' | 'audio' | 'tree' | 'document';
export type Trail = { path: string; title: string }[];
export type Folder = { path: string; name: string; count: number; title: string; about: string };
export type Collection = Folder & { kinds: Partial<Record<Kind, number>>; items: IndexedItem[] };
export type HomePage = { collections: Collection[]; total: number };
export type CollectionsPage = { groups: { path: string; title: string; count: number; collections: Collection[] }[]; total: number; page: number; pages: number; loose: number };
export type TranscriptLine = { startMs: number | null; text: string };
export type IndexedPage = {
  missingFolder?: true; items: IndexedItem[]; folders: Collection[]; folder?: Folder; trail: Trail; kinds: Partial<Record<Kind, number>>;
  total: number; page: number; pages: number; folderPage: number; folderPages: number; facets: Record<string, string[]>;
};
type Request = { kind: 'info' } | { kind: 'home'; caseCollection?: string } | { kind: 'collections'; query: string; page: number } | { kind: 'transcript'; path: string } | { kind: 'known'; paths: string[] } | { kind: 'suggest'; query: string; folder: string } | { kind: 'file' | 'object'; key: string; edition?: string } |
  { kind: 'page'; folder: string | null; recursive: boolean; query: string; page: number; folderPage: number; filters: [string, string][]; type?: string; within?: string };

export const objectHref = (id: string, edition?: string) =>
  '#/object?' + new URLSearchParams(edition ? { id, edition } : { id });

type Pointer = { version?: number; sqlite?: { catalogHash: string; releaseId: string }; fullTextUrl?: string };
export async function readIndexPointer(config: Config, configURL: string) {
  if (!config.catalogUrl) return null;
  const pointerUrl = new URL(config.catalogUrl, configURL);
  if (pointerUrl.origin !== location.origin) throw new Error('Invalid catalog origin');
  const response = await fetch(pointerUrl, { signal: AbortSignal.timeout(15_000), redirect: 'error', cache: 'no-store' });
  if (!response.ok) throw new Error('Configured catalog pointer is unavailable');
  const pointer = await response.json() as Pointer;
  if (!pointer.sqlite) return null;
  const url = new URL(pointer.fullTextUrl || '', pointerUrl);
  if (pointer.version !== 1 || url.origin !== location.origin ||
    !url.pathname.startsWith(new URL('.', pointerUrl).pathname) || !pointer.fullTextUrl ||
    !/^[a-z0-9-]+$/.test(pointer.sqlite.releaseId) || !/^[a-f0-9]{64}$/.test(pointer.sqlite.catalogHash))
    throw new Error('Invalid SQLite catalog pointer');
  return { url: url.href, ...pointer.sqlite };
}

export class IndexedCatalog {
  private readonly worker = new Worker(new URL('./fulltext-worker.js', import.meta.url), { type: 'module' });
  private readonly pending = new Map<number, (data?: { result: unknown; error?: string }) => void>();
  private id = 0;
  onFailure?: () => void;
  constructor(readonly pointer: NonNullable<Awaited<ReturnType<typeof readIndexPointer>>>, private readonly config: Config) {
    this.worker.onmessage = ({ data }) => this.pending.get(data.id)?.(data);
    this.worker.onerror = () => this.failed();
    this.worker.onmessageerror = () => this.failed();
  }
  request<T>(request: Request): Promise<T> {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.failed(), 20_000);
      this.pending.set(id, response => {
        this.pending.delete(id);
        clearTimeout(timer);
        if (!response || response.error) reject(new Error('SQLite catalog could not be queried'));
        else resolve(response.result as T);
      });
      this.worker.postMessage({ id, ...this.pointer, config: { display: this.config.display }, objects: request });
    });
  }
  private failed() {
    this.onFailure?.();
    this.close();
  }
  close() {
    this.onFailure = undefined;
    this.worker.terminate();
    for (const settle of this.pending.values()) settle();
  }
}
