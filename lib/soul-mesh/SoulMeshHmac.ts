import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { SoulMeshMessage } from './SoulMeshProtocol';
import { canonicalModernMeshRequest, canonicalLegacyMeshResponse } from './GoCanonicalJson';

const MAX_CLOCK_SKEW_MS = 30_000;

function canonicalize(message: SoulMeshMessage, nonce: string): string {
  return canonicalModernMeshRequest(message, nonce);
}

export function createSoulMeshNonce(): string {
  return randomBytes(24).toString('base64url');
}

function assertHmacSecret(secret: string): void {
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) throw new Error('SOUL_MESH_HMAC_SECRET_TOO_SHORT');
}

function digest(value: string, secret: string): string {
  assertHmacSecret(secret);
  return createHmac('sha256', secret).update(value, 'utf8').digest('hex');
}

export function signCanonicalSoulMeshResponse(
  request: SoulMeshMessage,
  payload: unknown,
  kind: 'response' | 'error',
  secret: string,
  traceId = request.meta?.traceId ?? request.correlationId,
): { message: SoulMeshMessage & { nonce: string; hmac: string }; nonce: string; hmac: string } {
  assertHmacSecret(secret);
  const nonce = createSoulMeshNonce();
  const base: SoulMeshMessage = {
    protocol: request.protocol,
    contractVersion: request.contractVersion,
    id: randomBytes(16).toString('hex'),
    correlationId: request.correlationId,
    source: request.target,
    target: request.source,
    kind,
    capability: request.capability,
    payload,
    timestamp: Date.now(),
    meta: {
      runtime: 'nextjs-ai-chatbot',
      transport: 'HTTP',
      encoding: 'json',
      version: request.contractVersion,
      nonce,
      traceId,
    },
  };
  const hmac = signSoulMeshMessage(base, secret, nonce);
  const message = { ...base, nonce, hmac };
  return { message, nonce, hmac };
}

export function verifyCanonicalSoulMeshResponse(
  request: SoulMeshMessage,
  response: SoulMeshMessage & { nonce?: string; hmac?: string },
  secret: string,
  now = Date.now(),
): boolean {
  const nonce = String(response.nonce ?? response.meta?.nonce ?? '').trim();
  const hmac = String(response.hmac ?? '').trim();
  if (!nonce || !hmac) return false;
  if (response.correlationId !== request.correlationId) return false;
  if (response.source !== request.target || response.target !== request.source) return false;
  if (response.kind !== 'response' && response.kind !== 'error') return false;
  return verifySoulMeshMessage(response, secret, nonce, hmac, now);
}

export function signSoulMeshMessage(message: SoulMeshMessage, secret: string, nonce: string): string {
  if (!secret) throw new Error('SOUL_MESH_HMAC_SECRET_MISSING');
  assertHmacSecret(secret);
  return createHmac('sha256', secret).update(canonicalize(message, nonce), 'utf8').digest('hex');
}

export function verifySoulMeshMessage(message: SoulMeshMessage, secret: string, nonce: string, hmac: string, now = Date.now()): boolean {
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32 || !nonce || !hmac || !Number.isFinite(message.timestamp)) return false;
  if (Math.abs(now - message.timestamp) > MAX_CLOCK_SKEW_MS) return false;
  const expected = signSoulMeshMessage(message, secret, nonce);
  const actual = Buffer.from(hmac, 'hex');
  const wanted = Buffer.from(expected, 'hex');
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}


export function signSoulMeshResponse(
  request: SoulMeshMessage,
  payload: unknown,
  kind: 'response' | 'error',
  secret: string,
): { message: SoulMeshMessage; nonce: string; hmac: string } {
  if (!secret) throw new Error('SOUL_MESH_HMAC_SECRET_MISSING');
  assertHmacSecret(secret);
  const message: SoulMeshMessage = {
    protocol: 'soul-mesh/1',
    contractVersion: '1.1.0',
    id: randomBytes(16).toString('hex'),
    correlationId: request.correlationId,
    source: request.target,
    target: request.source,
    kind,
    capability: request.capability,
    payload,
    timestamp: Date.now(),
    meta: {
      runtime: 'nextjs-ai-chatbot',
      transport: 'HTTP',
      encoding: 'json',
      version: request.contractVersion,
      traceId: request.meta?.traceId ?? request.correlationId,
    },
  };
  const nonce = createSoulMeshNonce();
  const canonical = canonicalLegacyMeshResponse({
    contractVersion: message.contractVersion,
    id: message.id,
    source: message.source,
    target: message.target,
    timestamp: message.timestamp,
    correlationId: message.correlationId,
    kind,
    capability: message.capability,
    payload: message.payload,
  }, nonce);
  const hmac = digest(canonical, secret);
  return { message, nonce, hmac };
}

export function verifySoulMeshResponse(
  request: SoulMeshMessage,
  response: SoulMeshMessage & { nonce?: string; hmac?: string },
  secret: string,
  nonce = response.nonce ?? response.meta?.nonce ?? '',
  hmacValue = response.hmac ?? '',
  now = Date.now(),
): boolean {
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32 || !nonce || !hmacValue) return false;
  if (response.correlationId !== request.correlationId) return false;
  if (response.source !== request.target || response.target !== request.source) return false;
  if (response.kind !== 'response' && response.kind !== 'error') return false;
  if (!Number.isFinite(response.timestamp) || Math.abs(now - response.timestamp) > MAX_CLOCK_SKEW_MS) return false;
  const canonical = canonicalLegacyMeshResponse({
    contractVersion: response.contractVersion,
    id: response.id,
    source: response.source,
    target: response.target,
    timestamp: response.timestamp,
    correlationId: response.correlationId,
    kind: response.kind,
    capability: response.capability,
    payload: response.payload,
  }, nonce);
  try {
    const expected = createHmac('sha256', secret).update(canonical, 'utf8').digest('hex');
    if (!/^[0-9a-f]{64}$/i.test(hmacValue)) return false;
    const actual = Buffer.from(hmacValue, 'hex');
    const wanted = Buffer.from(expected, 'hex');
    return actual.length === wanted.length && timingSafeEqual(actual, wanted);
  } catch {
    return false;
  }
}
