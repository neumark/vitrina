// Plain-language labels shared by the viewer's screens ([VIT-57](../tickets/VIT-57.md)).
import { extensionOf, kindOf, kinds } from '../src/kinds.mjs';
import { text } from '../src/ui-model.ts';
import type { Config, Item } from '../src/ui-model.ts';
import type { IndexedItem, Kind } from './indexed-catalog.ts';
import { objectHref } from './indexed-catalog.ts';
import { itemHref } from '../src/ui-model.ts';

const names: Record<Kind, [one: string, many: string]> = {
  video: ['video', 'videos'], photo: ['photo', 'photos'], audio: ['audio recording', 'audio recordings'],
  tree: ['family tree', 'family trees'], document: ['document', 'documents'],
};
export const filterNames: Record<Kind, string> = { video: 'Videos', photo: 'Photos', audio: 'Audio', tree: 'Family trees', document: 'Documents' };
export const allKinds = kinds as Kind[];
export const kind = (path: string) => kindOf(path) as Kind;

export const plural = (count: number, one: string, many = one + 's') => `${count.toLocaleString()} ${count === 1 ? one : many}`;

/** "48 photos, 3 videos", most frequent first. */
export function contents(tally: Partial<Record<Kind, number>>): string {
  return allKinds.filter(name => tally[name]).sort((a, b) => tally[b]! - tally[a]!)
    .map(name => plural(tally[name]!, ...names[name])).join(', ');
}

/** "Video, 1988" or "PDF": the kind, with the year only when the instance maps a date field. */
export function kindLabel(item: Item, config: Config): string {
  const found = kind(item.path);
  const label = found === 'document' ? extensionOf(item.path).toUpperCase() || 'File'
    : { video: 'Video', photo: 'Photo', audio: 'Audio', tree: 'Family tree' }[found];
  const year = /^\d{4}(?=-|$)/.exec(text(item.metadata[config.display?.browseDate || 'date']))?.[0];
  return year ? `${label}, ${year}` : label;
}

export const hrefOf = (item: IndexedItem) => item.objectId ? objectHref(item.objectId) : itemHref(item.path);

/** Metadata keys such as eventDate read as "Event date". */
export function fieldLabel(field: string): string {
  const words = field.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : field;
}

export function clock(milliseconds: number): string {
  const seconds = Math.floor(milliseconds / 1000), hours = Math.floor(seconds / 3600);
  const rest = `${String(Math.floor(seconds / 60) % 60).padStart(hours ? 2 : 1, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  return hours ? `${hours}:${rest}` : rest;
}

export function fileSize(bytes: number): string {
  const units = ['bytes', 'KB', 'MB', 'GB'];
  let value = bytes, unit = 0;
  while (value >= 1000 && unit < units.length - 1) { value /= 1000; unit++; }
  return `${unit && value < 10 ? value.toFixed(1) : Math.round(value).toLocaleString()} ${units[unit]}`;
}
