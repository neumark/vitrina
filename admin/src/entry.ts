// The companion stage uses only committed source and the platform transport.
import { companionDescriptor } from './companion-contract.mjs';
import type { CompanionParams, CompanionResults } from './companion-types';
import { mountWizard } from './wizard.ts';

type Catalog = { schemaVersion: number; methods: { method: string; paramsSchema: unknown; resultSchema: unknown }[] };
type Reply = { ok: true; data: unknown } | { ok: false; message?: string };
type Runtime = {
  transport: { protocolRequest(protocol: string, method: string, params: unknown[]): Promise<Reply> };
};

function canonicalJSON(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJSON(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

async function request<K extends keyof CompanionParams>(operation: K, params: CompanionParams[K]) {
  const runtime = (globalThis as typeof globalThis & { __immediatelyRun__?: Runtime }).__immediatelyRun__;
  if (!runtime) throw new Error('Open this wizard from the Vitrina CLI.');
  const response = await runtime.transport.protocolRequest('companion', 'catalog', [{}]);
  if (!response.ok) throw new Error('Allow the companion in immediately.run, then retry.');
  const catalog = response.data as Catalog;
  const method = `vitrina.${operation}`;
  const expected = companionDescriptor.methods.find(entry => entry.method === method);
  const offered = catalog?.schemaVersion === 1 && catalog.methods.find(entry => entry.method === method);
  if (!offered || !expected || canonicalJSON(expected.paramsSchema) !== canonicalJSON(offered.paramsSchema) ||
      canonicalJSON(expected.resultSchema) !== canonicalJSON(offered.resultSchema))
    throw new Error('This method is unavailable for the current companion connection.');
  const reply = await runtime.transport.protocolRequest('companion', 'invoke', [{ method, params }]);
  if (!reply.ok) throw new Error(reply.message || 'The immediately.run host refused this operation.');
  return reply.data as CompanionResults[K];
}

mountWizard(request);
