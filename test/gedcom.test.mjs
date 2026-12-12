import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { decodeGedcom, familyBranch, parseGedcom } from '../src/gedcom.ts';

const source = await readFile(new URL('./fixtures/family-tree.ged', import.meta.url), 'utf8');

test('parses names and events and joins relationships declared on either record', () => {
  const tree = parseGedcom(source);
  const alice = tree.people.get('@I1@');
  assert.equal(alice.name, 'Alice Sample');
  assert.deepEqual(alice.birth, { date: '12 MAY 1970', place: 'Example City' });
  assert.deepEqual([...alice.parents], ['@I3@', '@I2@']);
  assert.deepEqual([...alice.children], ['@I4@']);
  assert.deepEqual([...alice.partners], ['@I5@']);
  assert.deepEqual([...tree.people.get('@I4@').parents], ['@I5@', '@I1@']);
  assert.equal(familyBranch(tree, alice, 'parents').relatives[1].relatives[0].person.name, 'Áron Example');
  assert.equal(tree.incomplete, false);
});

test('supports UTF-8 and BOM-marked UTF-16; rejects unsupported or incomplete input', () => {
  assert.equal(decodeGedcom(Buffer.from(source, 'utf8')), source);
  const utf16 = Buffer.concat([Buffer.of(0xff, 0xfe), Buffer.from(source, 'utf16le')]);
  assert.equal(decodeGedcom(utf16), source);
  assert.throws(() => decodeGedcom(Uint8Array.of(0x80)), /Re-export the tree as UTF-8/);
  assert.throws(() => parseGedcom('0 HEAD\n1 CHAR ANSEL\n0 TRLR'), /Re-export the tree as UTF-8/);
  assert.throws(() => parseGedcom(source.replace('0 TRLR', '')), /incomplete/);
  assert.throws(() => parseGedcom(source.replace('@I2@ INDI', '@I1@ INDI')), /duplicate record IDs/);
  assert.throws(() => parseGedcom('<html>Log in</html>'), /not a valid GEDCOM/);
});

test('ignores dangling references and stops recursive branches at cycles and size bounds', () => {
  const tree = parseGedcom(source.replace('1 CHIL @I2@', '1 CHIL @I2@\n1 CHIL @MISSING@'));
  assert.equal(tree.incomplete, true);
  const alice = tree.people.get('@I1@');
  tree.people.get('@I2@').parents.add(alice.id);
  const bianca = familyBranch(tree, alice, 'parents').relatives[1];
  assert.equal(bianca.truncated, true);
  assert.deepEqual(bianca.relatives.map(branch => branch.person.id), ['@I6@']);

  for (let count = 0; count < 120; count++) {
    const id = `@child${count}@`;
    tree.people.set(id, { ...alice, id, children: new Set() });
    alice.children.add(id);
  }
  const crowded = familyBranch(tree, alice, 'children');
  assert.equal(crowded.relatives.length, 95);
  assert.equal(crowded.truncated, true);
});
