import { signGoRequest, verifyGoLegacyResponse } from './GoMeshCanonical';
import { createHmac, randomUUID } from 'node:crypto';
import { verifyCanonicalSoulMeshResponse, verifySoulMeshResponse } from './SoulMeshHmac';
import type { SoulMeshMessage } from './SoulMeshProtocol';
import { createSoulMeshMessage, SOUL_MESH_PROTOCOL } from './SoulMeshProtocol';

export const NUCLEUS_ID = 'N05' as const;
export const PEERS = ['N01', 'N02', 'N03', 'N04', 'N06', 'N07'] as const;
export type N05Peer = (typeof PEERS)[number];

const urls: Record<N05Peer, string | undefined> = {
  N01: process.env.SOUL_MESH_N01_URL,
  N02: process.env.SOUL_MESH_N02_URL,
  N03: process.env.SOUL_MESH_N03_URL,
  N04: process.env.SOUL_MESH_N04_URL,
  N06: process.env.SOUL_MESH_N06_URL,
  N07: process.env.SOUL_MESH_N07_URL,
};

function nonce(): string { return randomUUID().replaceAll('-', '').padEnd(32, '0').slice(0, 32); }
function canonical(message: SoulMeshMessage, nonceValue: string): string {
  return JSON.stringify({
    protocol: message.protocol,
    contractVersion: message.contractVersion,
    id: message.id,
    correlationId: message.correlationId,
    source: message.source,
    target: message.target,
    kind: message.kind,
    capability: message.capability ?? null,
    payload: message.payload,
    timestamp: message.timestamp,
    transport: message.meta?.transport,
    meta: message.meta ?? null,
    nonce: nonceValue,
  });
}
function hmac(message: SoulMeshMessage, nonceValue: string, secret: string): string {
  if (Buffer.byteLength(secret, 'utf8') < 32) throw new Error('SOUL_MESH_HMAC_SECRET_TOO_SHORT');
  return createHmac('sha256', secret).update(canonical(message, nonceValue), 'utf8').digest('hex');
}

function assertResponse(message: SoulMeshMessage, response: SoulMeshMessage, target: N05Peer) {
  if (response.protocol !== SOUL_MESH_PROTOCOL) throw new Error('SOUL_MESH_PROTOCOL_MISMATCH');
  if (response.contractVersion !== message.contractVersion) throw new Error('SOUL_MESH_CONTRACT_VERSION_MISMATCH');
  if (response.correlationId !== message.correlationId) throw new Error('SOUL_MESH_CORRELATION_MISMATCH');
  if (response.source !== target || response.target !== NUCLEUS_ID) throw new Error('SOUL_MESH_ROUTE_MISMATCH');
}

export async function sendTo(target: N05Peer, capability: string, payload: unknown, timeoutMs = 15_000, retries = 1,correlationIdOverride?:string): Promise<SoulMeshMessage> {
  const url = urls[target];
  if (!url) throw new Error(`SOUL_MESH_PEER_URL_NOT_CONFIGURED:${target}`);
  if (!capability.trim()) throw new Error('SOUL_MESH_CAPABILITY_REQUIRED');

  const correlationId = correlationIdOverride?.trim()||randomUUID();
  const nonceValue = nonce();
  const message = createSoulMeshMessage({
    source: NUCLEUS_ID,
    target,
    kind: 'request',
    capability,
    payload,
    correlationId,
    nonce: nonceValue,
    meta: { runtime: 'nextjs-ai-chatbot', transport: 'HTTP', encoding: 'json', version: '1.1.0', nonce: nonceValue, traceId: correlationId },
  });

  const retrySafe=new Set(['mesh.ping','mesh.describe','mesh.health','mesh.handshake','capability.list','sara.health','sara.state','sara.capabilities','sara.trace']).has(capability);
  const retryLimit=retrySafe&&Number.isFinite(retries)?Math.max(0,Math.min(3,Math.trunc(retries))):0;
  let lastError: unknown;
  for (let attempt = 0; attempt <= retryLimit; attempt += 1) {
    const attemptNonce=attempt===0?nonceValue:nonce();
    const wire={...message,nonce:attemptNonce,timestamp:Date.now(),meta:{...message.meta,nonce:attemptNonce}};
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const secret = process.env.SOUL_MESH_HMAC_SECRET?.trim() ?? '';
      const token = process.env.SOUL_MESH_TOKEN?.trim() ?? '';
      const headers: Record<string, string> = {
        'content-type': 'application/json',
        accept: 'application/json',
        'x-soul-correlation-id': correlationId,
      };
      if (token) headers.authorization = `Bearer ${token}`;
      if (secret) {
        headers['x-soul-mesh-nonce'] = attemptNonce;
        headers['x-soul-mesh-hmac'] = target==='N07'?signGoRequest(wire,secret,attemptNonce):hmac(wire, attemptNonce, secret);
      } else if (token) {
        headers.authorization = `Bearer ${token}`;
      } else if (process.env.NODE_ENV === 'production') {
        throw new Error(`SOUL_MESH_AUTH_NOT_CONFIGURED:${target}`);
      }
      const response = await fetch(`${url.replace(/\/$/, '')}/api/soul-mesh`, {
        method: 'POST', headers, body: JSON.stringify(wire), signal: controller.signal, cache: 'no-store',
      });
      const body = await response.json() as SoulMeshMessage & { nonce?: string; hmac?: string };
      assertResponse(message, body, target);
      if (secret) {
        const responseNonce = String(body.nonce ?? body.meta?.nonce ?? '').trim();
        const responseHmac = String(body.hmac ?? '').trim();
        const validResponse = message.target==='N07'?verifyGoLegacyResponse(message,body,secret):['N02','N03','N04'].includes(message.target)
          ? verifySoulMeshResponse(message, body, secret, responseNonce, responseHmac)
          : verifyCanonicalSoulMeshResponse(message, body, secret);
        if (!validResponse) {
          throw new Error('SOUL_MESH_RESPONSE_HMAC_INVALID');
        }
      }
      if (!response.ok || body.kind === 'error') throw new Error(`SOUL_MESH_REMOTE_ERROR:${target}:${response.status}`);
      return body;
    } catch (error) {
      lastError = error;
      if (attempt < retryLimit && (error instanceof TypeError || (error instanceof Error && (error.name==='AbortError'||/SOUL_MESH_REMOTE_ERROR:.*:(408|429|5\d\d)$/.test(error.message))))) await new Promise(resolve => setTimeout(resolve, 150 * 2 ** attempt));
      else break;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`SOUL_MESH_REQUEST_FAILED:${target}`);
}

export async function requestPeerCapability(target: N05Peer, capability: string, payload: unknown, timeoutMs?: number) {
  return sendTo(target, capability, payload, timeoutMs);
}

export async function describePeer(target: N05Peer, timeoutMs?: number) {
  return sendTo(target, 'mesh.describe', {}, timeoutMs);
}

export const N05_OUT_CHANNELS = PEERS.map(peer => `N05.OUT.${peer}`);
export const N05_IN_CHANNELS = PEERS.map(peer => `N05.IN.${peer}`);
