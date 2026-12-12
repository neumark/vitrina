// Read the subset of GEDCOM needed for family-tree navigation.
export const MAX_GEDCOM_BYTES = 16 * 1024 * 1024;
const MAX_LINES = 500_000;
const MAX_LINE_LENGTH = 16_384;

type Event = { date?: string; place?: string };
export type Person = {
  id: string;
  name: string;
  birth?: Event;
  death?: Event;
  parents: Set<string>;
  partners: Set<string>;
  children: Set<string>;
};
type Family = { parents: Set<string>; children: Set<string> };
export type FamilyTree = { people: Map<string, Person>; incomplete: boolean };
export type Branch = { person: Person; relatives: Branch[]; truncated: boolean };
export type Direction = 'parents' | 'children';

const unknownName = 'Unnamed person';
const isPointer = (value: string) => value !== '@VOID@' && /^@[^@\s]+@$/.test(value);

export function decodeGedcom(bytes: Uint8Array): string {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
    : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  try { return new TextDecoder(encoding, { fatal: true }).decode(bytes); }
  catch { throw new Error('Unsupported GEDCOM encoding. Re-export the tree as UTF-8.'); }
}

export function parseGedcom(text: string): FamilyTree {
  const people = new Map<string, Person>();
  const families = new Map<string, Family>();
  const memberships: { person: string; family: string; role: keyof Family }[] = [];
  const seenIds = new Set<string>();
  const parents: string[] = [];
  let person: Person | undefined;
  let family: Family | undefined;
  let event: Event | undefined;
  let head = false, trailer = false, incomplete = false, lines = 0;

  for (const [raw] of text.replace(/^\uFEFF/, '').matchAll(/[^\r\n]+/g)) {
    if (++lines > MAX_LINES || raw.length > MAX_LINE_LENGTH) throw new Error('This GEDCOM exceeds the viewer’s size limits.');
    if (!raw.trim()) continue;
    const line = /^(\d{1,2})[ \t]+(?:(@[^@\s]+@)[ \t]+)?([A-Z0-9_]+)(?:[ \t]+(.*))?$/.exec(raw);
    if (!line || trailer || raw.includes('\0')) throw new Error('This file is not a valid GEDCOM tree.');
    const [, depth, id, tag, payload] = line;
    const level = Number(depth), value = payload?.trim() || '';
    if (level > parents.length || (level !== 0 && !head)) throw new Error('This file is not a valid GEDCOM tree.');
    const parent = parents[level - 1];
    parents.length = level;
    parents.push(tag);

    if (level === 0) {
      if ((!head && tag !== 'HEAD') || (head && tag === 'HEAD')) throw new Error('This file is not a valid GEDCOM tree.');
      head = true;
      trailer = tag === 'TRLR';
      person = undefined;
      family = undefined;
      event = undefined;
      if (id) {
        if (seenIds.has(id)) throw new Error('This GEDCOM contains duplicate record IDs.');
        seenIds.add(id);
      }
      if (tag === 'INDI' || tag === 'FAM') {
        if (!id) throw new Error('A person or family is missing its GEDCOM record ID.');
        if (tag === 'INDI') {
          person = { id, name: '', parents: new Set(), children: new Set(), partners: new Set() };
          people.set(id, person);
        } else {
          family = { parents: new Set(), children: new Set() };
          families.set(id, family);
        }
      }
    } else if (level === 1) {
      event = undefined;
      if (parent === 'HEAD' && tag === 'CHAR' && !/^(?:utf-8|unicode|ascii)$/i.test(value))
        throw new Error('Unsupported GEDCOM encoding. Re-export the tree as UTF-8.');
      if (person) {
        if (tag === 'NAME' && !person.name) person.name = value.replace(/^@@/, '@').replace(/\/([^/]*)\//, '$1').replace(/\s+/g, ' ').trim();
        if (tag === 'BIRT') event = person.birth ??= {};
        if (tag === 'DEAT') event = person.death ??= {};
        if ((tag === 'FAMC' || tag === 'FAMS') && isPointer(value))
          memberships.push({ person: person.id, family: value, role: tag === 'FAMC' ? 'children' : 'parents' });
      } else if (family && isPointer(value)) {
        if (tag === 'HUSB' || tag === 'WIFE') family.parents.add(value);
        if (tag === 'CHIL') family.children.add(value);
      }
    } else if (level === 2 && event && value) {
      if (tag === 'DATE') event.date ??= value;
      if (tag === 'PLAC') event.place ??= value;
    }
  }
  if (!trailer) throw new Error('The GEDCOM file is incomplete or invalid.');
  if (!people.size) throw new Error('This GEDCOM does not contain any people.');
  for (const person of people.values()) person.name ||= unknownName;

  for (const { person: id, family: familyId, role } of memberships) {
    const record = families.get(familyId);
    if (record) record[role].add(id);
    else incomplete = true;
  }

  function resolvePeople(ids: Set<string>) {
    const found: Person[] = [];
    for (const id of ids) {
      const person = people.get(id);
      if (person) found.push(person);
      else incomplete = true;
    }
    return found;
  }
  for (const family of families.values()) {
    const adults = resolvePeople(family.parents);
    if (adults.length > 2) throw new Error('A GEDCOM family has more than two partners.');
    const children = resolvePeople(family.children);
    if (adults.length === 2) {
      adults[0].partners.add(adults[1].id);
      adults[1].partners.add(adults[0].id);
    }
    for (const adult of adults) for (const child of children) {
      adult.children.add(child.id);
      child.parents.add(adult.id);
    }
  }
  return { people, incomplete };
}

export function familyBranch(tree: FamilyTree, person: Person, direction: Direction): Branch {
  // Up to three generations of relatives and at most 96 cards. A shared
  // ancestor may occur on more than one branch, but never repeats on one path.
  const path = new Set<string>();
  let remaining = 96;
  function visit(person: Person, depth: number): Branch {
    remaining--;
    path.add(person.id);
    const relatives: Branch[] = [];
    let truncated = false;
    for (const id of person[direction]) {
      if (!remaining || depth === 3) {
        truncated = true;
        break;
      }
      if (path.has(id)) {
        truncated = true;
        continue;
      }
      const relative = tree.people.get(id);
      if (relative) relatives.push(visit(relative, depth + 1));
    }
    path.delete(person.id);
    return { person, relatives, truncated };
  }
  return visit(person, 0);
}
