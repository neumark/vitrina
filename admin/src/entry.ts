// The ordinary immediately.run app uses the host's session-scoped capability.
import { companionDescriptor } from './companion-contract.mjs';
import { createCompanionClient } from './companion-client.mjs';
import type { CompanionParams, CompanionResults } from './companion-types';
import { mountWizard } from './wizard.ts';

const invoke = createCompanionClient(companionDescriptor);

async function request<K extends keyof CompanionParams>(operation: K, params: CompanionParams[K]) {
  return await invoke(`vitrina.${operation}`, params) as CompanionResults[K];
}

mountWizard(request);
