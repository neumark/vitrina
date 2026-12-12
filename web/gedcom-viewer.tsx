import React, { useEffect, useMemo, useRef, useState } from 'react';
import { decodeGedcom, familyBranch, MAX_GEDCOM_BYTES, parseGedcom } from '../src/gedcom.ts';
import type { Branch, Direction, FamilyTree, Person } from '../src/gedcom.ts';
import type { ViewerProps } from './file-viewers.tsx';

async function loadTree(url: string, signal: AbortSignal) {
  const response = await fetch(url, { credentials: 'same-origin', redirect: 'error', signal });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error('Could not load the GEDCOM file.');
  }
  const sizeError = 'This GEDCOM is too large to preview (maximum 16 MiB).';
  if (Number(response.headers.get('content-length')) > MAX_GEDCOM_BYTES) {
    await response.body.cancel();
    throw new Error(sizeError);
  }
  const reader = response.body.getReader(), chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > MAX_GEDCOM_BYTES) throw new Error(sizeError);
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return parseGedcom(decodeGedcom(bytes));
}

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const lifeDates = (person: Person) => [person.birth?.date, person.death?.date].filter(Boolean).join(' – ');
const eventText = (event: Person['birth']) => [event?.date, event?.place].filter(Boolean).join(' · ');

function PersonButton({ person, select }: { person: Person; select: (id: string) => void }) {
  const dates = lifeDates(person);
  return <button type="button" className="gedcom-person" onClick={() => select(person.id)}>
    {person.name}{dates && <small>{dates}</small>}
  </button>;
}

function BranchList({ branches, select }: { branches: Branch[]; select: (id: string) => void }) {
  return <ul className="gedcom-branches">{branches.map(({ person, relatives, truncated }) => <li key={person.id}>
    <PersonButton person={person} select={select} />
    {relatives.length > 0 && <BranchList branches={relatives} select={select} />}
    {truncated && <p className="muted">More relatives or a repeated link.</p>}
  </li>)}</ul>;
}

function Explorer({ tree }: { tree: FamilyTree }) {
  const [selected, setSelected] = useState(() => tree.people.keys().next().value!);
  const [direction, setDirection] = useState<Direction>('parents');
  const [query, setQuery] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const person = tree.people.get(selected)!;
  const branch = useMemo(() => familyBranch(tree, person, direction), [tree, person, direction]);
  const search = useMemo(() => [...tree.people.values()].map(person => ({
    person, text: `${fold(person.name)} ${person.id.toLowerCase()}`,
  })), [tree]);
  const matches = useMemo(() => {
    const needle = fold(query.trim());
    const results: Person[] = [];
    if (needle) for (const { person, text } of search) {
      if (text.includes(needle)) results.push(person);
      if (results.length === 13) break;
    }
    return results;
  }, [search, query]);
  const partners = [...person.partners].slice(0, 12).map(id => tree.people.get(id)!);
  const select = (id: string) => {
    setSelected(id);
    setQuery('');
    heading.current?.focus();
  };
  const label = direction === 'parents' ? 'Ancestors' : 'Descendants';
  const birth = eventText(person.birth), death = eventText(person.death);
  return <section className="gedcom-tree" aria-label="Family tree">
    <h2>Family tree</h2>
    <p className="muted">{tree.people.size.toLocaleString()} {tree.people.size === 1 ? 'person' : 'people'}.
      {' '}Select a person to see their ancestors or descendants.</p>
    {tree.incomplete && <p role="status">Some records referred to people or families missing from the file.</p>}
    <div className="gedcom-controls">
      <label>Find a person<input type="search" value={query} maxLength={120} onChange={event => setQuery(event.target.value)} /></label>
      <label>Tree view<select value={direction} onChange={event => setDirection(event.target.value === 'parents' ? 'parents' : 'children')}>
        <option value="parents">Ancestors</option><option value="children">Descendants</option>
      </select></label>
    </div>
    {query.trim() && (matches.length ? <>
      <ul className="gedcom-people" aria-label="People matching your search">{matches.slice(0, 12).map(match => <li key={match.id}>
        <PersonButton person={match} select={select} />
      </li>)}</ul>
      {matches.length > 12 && <p className="muted">Showing the first 12 matches. Refine your search to see others.</p>}
    </> : <p role="status">No people match.</p>)}
    <div className="gedcom-focus">
      <h3 ref={heading} tabIndex={-1} aria-live="polite">{person.name}</h3>
      {birth && <p>Born: {birth}</p>}
      {death && <p>Died: {death}</p>}
      {partners.length > 0 && <div>
        <h4>Partners</h4>
        <ul className="gedcom-people">{partners.map(partner => <li key={partner.id}><PersonButton person={partner} select={select} /></li>)}</ul>
        {person.partners.size > partners.length && <p className="muted">Showing the first 12 partners.</p>}
      </div>}
    </div>
    <h4>{label}</h4>
    {branch.relatives.length > 0 ? <BranchList branches={branch.relatives} select={select} />
      : !branch.truncated && <p className="muted">No {label.toLowerCase()} recorded for this person.</p>}
    {branch.truncated && <p className="muted">More relatives or a repeated link.</p>}
  </section>;
}

export function GedcomViewer({ url }: ViewerProps) {
  const [result, setResult] = useState<{ url: string; tree: FamilyTree } | { url: string; error: string }>();
  useEffect(() => {
    const controller = new AbortController();
    const timeout = AbortSignal.timeout(20_000);
    void loadTree(url, AbortSignal.any([controller.signal, timeout])).then(loaded => {
      if (!controller.signal.aborted) setResult({ url, tree: loaded });
    }, reason => {
      if (!controller.signal.aborted) setResult({ url, error: timeout.aborted ? 'The family tree took too long to load.'
        : reason instanceof Error && !(reason instanceof TypeError) ? reason.message : 'Could not load the GEDCOM file.' });
    });
    return () => controller.abort();
  }, [url]);
  if (result?.url !== url) return <p role="status">Loading family tree…</p>;
  if ('error' in result) return <p role="status">{result.error} You can still open or download the file.</p>;
  return <Explorer key={url} tree={result.tree} />;
}
