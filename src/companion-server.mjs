import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { CompactEncrypt, compactDecrypt } from 'jose';
import { visit } from 'jsonc-parser';

export const companionRoute = '/immediately-run/companion/v1';
export const mediatorOrigin = 'https://immediately-run-devbridge.web.app';
const requestLimit = 32 * 1024;
const replyLimit = { describe: 64 * 1024, attach: 1024, disconnect: 1024, invoke: 1024 * 1024 };
const idleLimit = 30 * 60_000;
const lifetime = 8 * 60 * 60_000;
const launchLimit = 5 * 60_000;
const exchangeLimit = 4096;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export const companionId = () => randomBytes(16).toString('base64url');
const isId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{21}[AQgw]$/.test(value);
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasFields = (value, fields) => isObject(value) &&
  Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));

function parseBoundedJSON(bytes) {
  const text = decoder.decode(bytes);
  const containers = [];
  let values = 0;
  const invalid = () => { throw new Error('Invalid wire JSON'); };
  const count = () => { if (++values > 65_536) invalid(); };
  const begin = container => {
    count();
    containers.push(container);
    if (containers.length > 24) invalid();
  };
  visit(text, {
    onObjectBegin: () => begin(new Set()),
    onArrayBegin: () => begin(null),
    onObjectEnd: () => containers.pop(),
    onArrayEnd: () => containers.pop(),
    onObjectProperty(key) {
      const keys = containers.at(-1);
      if (keys.has(key)) invalid();
      keys.add(key);
    },
    onLiteralValue(value) {
      count();
      if (typeof value === 'number' && !Number.isFinite(value)) invalid();
    },
    onError: invalid,
  }, { disallowComments: true });
  return JSON.parse(text);
}

export async function makeCompanionWire(launchId, secret) {
  const root = await crypto.subtle.importKey('raw', Buffer.from(secret, 'base64url'), 'HKDF', false, ['deriveKey']);
  const derive = direction => crypto.subtle.deriveKey({
    name: 'HKDF', hash: 'SHA-256', salt: Buffer.from(launchId, 'base64url'),
    info: encoder.encode(`immediately.run/companion/v1/${direction}`),
  }, root, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const [request, reply] = await Promise.all([derive('request'), derive('reply')]);
  const keys = { request, reply };
  const header = { alg: 'dir', enc: 'A256GCM', kid: launchId };
  return {
    async seal(direction, value, limit) {
      const bytes = encoder.encode(JSON.stringify(value));
      if (bytes.length > limit) throw new Error('Wire message too large');
      return new CompactEncrypt(bytes).setProtectedHeader(header).encrypt(keys[direction]);
    },
    async open(direction, body, limit) {
      if (body.length > Math.ceil(4 * limit / 3) + 1024 || !/^[\w-]+\.\.[\w-]+\.[\w-]+\.[\w-]+$/.test(body))
        throw new Error('Invalid wire envelope');
      const { plaintext, protectedHeader } = await compactDecrypt(body, keys[direction], {
        keyManagementAlgorithms: ['dir'], contentEncryptionAlgorithms: ['A256GCM'],
      });
      if (plaintext.length > limit || protectedHeader.kid !== launchId ||
          !hasFields(protectedHeader, ['alg', 'enc', 'kid']))
        throw new Error('Invalid wire envelope');
      // Check duplicates in the exact bytes that JOSE authenticated as associated data.
      parseBoundedJSON(Buffer.from(body.split('.', 1)[0], 'base64url'));
      return parseBoundedJSON(plaintext);
    },
  };
}

const grantFields = ['offerId', 'connectionId'];
const fields = {
  describe: [],
  attach: [...grantFields, 'methods'],
  disconnect: grantFields,
  invoke: [...grantFields, 'sequence', 'method', 'params'],
};

export class CompanionRefusal extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export async function listenCompanion({ stage, descriptor, validateParams, invoke, onClose, mediator = mediatorOrigin }) {
  const launchId = companionId(), secret = randomBytes(32).toString('base64url'), offerId = companionId();
  const wire = await makeCompanionWire(launchId, secret);
  const offered = new Set(descriptor.methods.map(method => method.method));
  const launchDeadline = performance.now() + launchLimit;
  const requests = new Set();
  let connection, attached = false, ended = false, busy = false, expiryTimer, exchanges = 0;
  const end = () => {
    if (ended) return;
    ended = true;
    connection?.abort.abort();
    connection = undefined;
    clearTimeout(expiryTimer);
    onClose();
  };
  const expireAt = deadline => {
    clearTimeout(expiryTimer);
    expiryTimer = setTimeout(end, Math.max(0, deadline - performance.now()));
    expiryTimer.unref();
  };
  expireAt(launchDeadline);
  const success = data => ({ ok: true, data });
  const failure = (code, message) => ({ ok: false, code, message });
  const forbidden = () => failure('forbidden', 'Companion authority denied');

  async function dispatch(input) {
    const now = performance.now();
    if (ended || (!attached && now >= launchDeadline) ||
        (connection && now >= Math.min(connection.deadline, connection.idleUntil))) {
      end();
      return forbidden();
    }
    if (requests.has(input.requestId)) return forbidden();
    requests.add(input.requestId);
    if (input.version !== 1) return failure('invalid', 'Unsupported companion protocol version');
    if (!hasFields(input.stage, Object.keys(stage)) || !Object.keys(stage).every(key => stage[key] === input.stage[key]))
      return forbidden();
    if (!hasFields(input, ['version', 'requestId', 'kind', 'stage', ...fields[input.kind]]))
      return failure('invalid-params', 'Invalid companion request');
    if (input.kind === 'describe') return success({ offerId, descriptor });
    if (input.offerId !== offerId) return forbidden();
    if (input.kind === 'attach') {
      const { connectionId, methods } = input;
      if (attached || !isId(connectionId) || !Array.isArray(methods) || !methods.length ||
          methods.length > offered.size || new Set(methods).size !== methods.length ||
          !methods.every(method => offered.has(method))) return forbidden();
      attached = true;
      connection = { connectionId, methods: new Set(methods), sequence: 0, deadline: now + lifetime, idleUntil: now + idleLimit,
        abort: new AbortController() };
      expireAt(connection.idleUntil);
      return success({ offerId, connectionId });
    }
    const active = connection;
    if (!active || input.connectionId !== active.connectionId) return forbidden();
    if (input.kind === 'disconnect') {
      active.abort.abort();
      end();
      return success({});
    }
    if (input.sequence !== active.sequence + 1) return forbidden();
    active.sequence++;
    if (!active.methods.has(input.method)) return forbidden();
    if (busy) return failure('conflict', 'A companion operation is already running');
    if (!validateParams(input.method, input.params)) return failure('invalid-params', 'Invalid companion arguments');
    busy = true;
    // Busy requests never refresh this lease. An admitted request keeps the slot
    // until the operation really finishes, even if its HTTP client disconnects.
    try {
      const data = await invoke(input.method, input.params, active.abort.signal);
      return success(data);
    } catch (error) {
      if (error instanceof CompanionRefusal) return failure(error.code, error.message);
      return failure('unknown', 'Vitrina could not complete the operation; inspect local state before retrying');
    } finally {
      busy = false;
      if (connection === active) {
        active.idleUntil = performance.now() + idleLimit;
        expireAt(Math.min(active.deadline, active.idleUntil));
      }
    }
  }

  let host;
  const server = createServer({ headersTimeout: 5000, requestTimeout: 10_000 }, async (request, response) => {
    const reject = status => response.writeHead(status).end();
    if (request.headers.host !== host || request.headers.origin !== mediator ||
        request.headers.authorization !== undefined || request.headers.cookie !== undefined)
      return reject(403);
    if (request.url !== companionRoute) return reject(404);
    response.setHeader('Access-Control-Allow-Origin', mediator);
    response.setHeader('Cache-Control', 'no-store');
    if (request.method === 'OPTIONS') {
      if (request.headers['access-control-request-method'] !== 'POST' ||
          request.headers['access-control-request-headers']?.toLowerCase() !== 'content-type') return reject(403);
      return response.writeHead(204, {
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Private-Network': 'true',
      }).end();
    }
    if (request.method !== 'POST' || request.headers['content-type'] !== 'application/jose') return reject(405);
    try {
      const limit = Math.ceil(4 * requestLimit / 3) + 1024;
      if (Number(request.headers['content-length']) > limit) return reject(413);
      const chunks = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > limit) return reject(413);
        chunks.push(chunk);
      }
      const input = await wire.open('request', Buffer.concat(chunks).toString('latin1'), requestLimit);
      if (exchanges >= exchangeLimit) {
        end();
        return reject(403);
      }
      exchanges++;
      if (!isObject(input) || typeof input.kind !== 'string' ||
          !Object.hasOwn(fields, input.kind) || !isId(input.requestId)) return reject(400);
      const envelope = { version: 1, requestId: input.requestId, kind: input.kind };
      let body;
      try {
        body = await wire.seal('reply', { ...envelope, ...await dispatch(input) }, replyLimit[input.kind]);
      } catch {
        body = await wire.seal('reply', { ...envelope, ...failure('unknown', 'Unusable companion response') }, replyLimit[input.kind]);
      }
      response.writeHead(200, { 'Content-Type': 'application/jose' }).end(body);
    } catch {
      reject(400);
    }
  });
  await new Promise((ok, no) => {
    server.once('error', no);
    server.listen(0, '127.0.0.1', ok);
  });
  host = `127.0.0.1:${server.address().port}`;
  const origin = `http://${host}`;
  return { origin, launchId, secret, stage, close: () => {
    connection?.abort.abort();
    end();
    return new Promise(ok => server.close(ok));
  } };
}
