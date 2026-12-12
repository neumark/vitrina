// Hosted entry; a reviewed host grant owns the connection ([VIT-45](../../tickets/VIT-45.md)).
import React from 'react';
import { Wizard } from './Wizard';

type HostTransport = {
  protocolRequest(protocol: string, method: string, params: unknown[]): Promise<{
    ok: boolean;
    data?: unknown;
    message?: string;
  }>;
};

async function request<T>(envelope: { version: 1; operation: string; input?: Record<string, unknown> }) {
  const runtime = globalThis as typeof globalThis & { __immediatelyRun__?: { transport: HostTransport } };
  const transport = runtime.__immediatelyRun__?.transport;
  if (!transport) throw new Error('Open this wizard from the Vitrina CLI on immediately.run.');
  const timeoutMs = envelope.operation === 'status' ? 8000 : 180_000;
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The host has not answered. Check the local session before retrying.')), timeoutMs);
  });
  try {
    const reply = await Promise.race([transport.protocolRequest('vitrina', 'admin', [envelope]), deadline]);
    if (!reply?.ok) throw new Error(reply?.message || 'The immediately.run host refused this operation.');
    return reply.data as T;
  } finally { clearTimeout(timer!); }
}

export default function App() {
  return <Wizard request={request} />;
}
