// Host-side test driver for the real encrypted local listener, on the companion
// library's test host (@immediately-run/cli/companion).
import assert from 'node:assert/strict';
import { connectTestHost } from '@immediately-run/cli/companion';

/** The launch secret a link carries, so a check can assert the page never shows it. */
export const launchSecret = launchUrl =>
  JSON.parse(new URLSearchParams(new URL(launchUrl).hash.slice(1)).get('ir-companion')).secret;

export async function connectFixture(session, { attach = true, methods: approved } = {}) {
  const host = await connectTestHost(session.launchUrl);
  const { descriptor } = host;
  const methods = approved ?? descriptor.methods.map(({ method }) => method);
  const attachConnection = () => host.attach(methods);
  if (attach) assert.equal((await attachConnection()).ok, true);
  return {
    descriptor, attachConnection,
    catalog: { ...descriptor, methods: descriptor.methods.filter(({ method }) => methods.includes(method)) },
    invoke: host.invoke,
    disconnect: host.disconnect,
  };
}
