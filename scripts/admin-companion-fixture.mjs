// Host-side test driver for the real encrypted local listener.
import assert from 'node:assert/strict';
import { companionId, companionRoute, makeCompanionWire, mediatorOrigin } from '../src/companion-server.mjs';

export async function connectFixture(session, { attach = true, methods: approved } = {}) {
  const wire = await makeCompanionWire(session.launchId, session.secret);
  const raw = (body, headers) => fetch(session.origin + companionRoute, {
    method: 'POST', headers: { Origin: mediatorOrigin, 'Content-Type': 'application/jose', ...headers }, body,
  });
  const seal = (kind, fields) => wire.seal('request', {
    version: 1, requestId: companionId(), kind, stage: session.stage, ...fields,
  }, 32 * 1024);
  const exchange = async (kind, fields) => {
    const body = await seal(kind, fields);
    const response = await raw(body);
    assert.equal(response.status, 200);
    const result = await wire.open('reply', await response.text(), 1024 * 1024);
    assert.equal(result.kind, kind);
    return result;
  };
  const offer = await exchange('describe');
  const { offerId, descriptor } = offer.data;
  const connectionId = companionId();
  const methods = approved ?? descriptor.methods.map(({ method }) => method);
  const grant = { offerId, connectionId };
  const attachConnection = () => exchange('attach', { ...grant, methods });
  if (attach) assert.equal((await attachConnection()).ok, true);
  let sequence = 0;
  return {
    descriptor, seal, raw, exchange, grant, attachConnection,
    openReply: response => response.text().then(body => wire.open('reply', body, 1024 * 1024)),
    catalog: { ...descriptor, methods: descriptor.methods.filter(({ method }) => methods.includes(method)) },
    invoke: (method, params) => exchange('invoke', { ...grant, sequence: ++sequence, method, params }),
    disconnect: () => exchange('disconnect', grant),
  };
}
