// Hosted entry; a reviewed host grant owns the connection ([VIT-45](../../tickets/VIT-45.md)).
import React from 'react';
import { invoke } from '@immediately-run/sdk/catalog';
import { protocolRequest } from '@immediately-run/sdk/sandboxUtils';
import { companionDescriptor } from './companion-contract.mjs';
import type { CompanionParams, CompanionResults } from './companion-types';
import { Wizard } from './Wizard';

type Catalog = { schemaVersion: number; methods: { method: string; paramsSchema: unknown; resultSchema: unknown }[] };

// RFC 8785 property ordering for the JSON schemas received over the typed catalog.
function canonicalJSON(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJSON(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

async function request<K extends keyof CompanionParams>(operation: K, params: CompanionParams[K]) {
  const method = `vitrina.${operation}`;
  const expected = companionDescriptor.methods.find(entry => entry.method === method);
  const catalog = await invoke<Catalog>('companion:catalog', {});
  const offered = catalog?.schemaVersion === 1 && catalog.methods.find(entry => entry.method === method);
  if (!offered || !expected || canonicalJSON(expected.paramsSchema) !== canonicalJSON(offered.paramsSchema) ||
      canonicalJSON(expected.resultSchema) !== canonicalJSON(offered.resultSchema))
    throw new Error('This method is unavailable for the current companion connection.');
  // The host gives invocation up to 180 seconds, including terminal confirmation.
  const reply = await protocolRequest('companion', 'invoke', [{ method, params }], { timeoutMs: 182_000 });
  if (!reply?.ok) throw new Error(reply?.message || 'The immediately.run host refused this operation.');
  return reply.data as CompanionResults[K];
}

export default function App() {
  return <Wizard request={request} />;
}
