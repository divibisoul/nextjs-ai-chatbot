import assert from 'node:assert/strict';
import test from 'node:test';
import { createHmac } from 'node:crypto';
import { signCanonicalSoulMeshResponse, signSoulMeshResponse } from './SoulMeshHmac';
import type { SoulMeshMessage } from './SoulMeshProtocol';

const secret = '01234567890123456789012345678901';
const canonicalRequest = (message: SoulMeshMessage, nonce: string) => JSON.stringify({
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
  nonce,
});

test('N05 peer client signs the N07 canonical request and verifies the signed response', async () => {
  const previousURL = process.env.SOUL_MESH_N01_URL;
  const previousSecret = process.env.SOUL_MESH_HMAC_SECRET;
  const previousFetch = globalThis.fetch;
  process.env.SOUL_MESH_N01_URL = 'http://n01.test/api/soul-mesh';
  process.env.SOUL_MESH_HMAC_SECRET = secret;
  const peer = await import('./peer-client');

  globalThis.fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as SoulMeshMessage;
    const headers = new Headers(init?.headers);
    const nonce = String(headers.get('x-soul-mesh-nonce'));
    assert.equal(headers.get('x-soul-mesh-hmac'), createHmac('sha256', secret).update(canonicalRequest(request, nonce)).digest('hex'));
    const signed = signCanonicalSoulMeshResponse(request, { ok: true }, 'response', secret);
    return new Response(JSON.stringify({ ...signed.message, nonce: signed.nonce, hmac: signed.hmac }), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  };
  try {
    const response = await peer.sendTo('N01', 'mesh.ping', { probe: 'n05-canonical' });
    assert.equal(response.source, 'N01');
    assert.equal(response.target, 'N05');
    assert.deepEqual(response.payload, { ok: true });
  } finally {
    globalThis.fetch = previousFetch;
    if (previousURL === undefined) delete process.env.SOUL_MESH_N01_URL;
    else process.env.SOUL_MESH_N01_URL = previousURL;
    if (previousSecret === undefined) delete process.env.SOUL_MESH_HMAC_SECRET;
    else process.env.SOUL_MESH_HMAC_SECRET = previousSecret;
  }
});

test('N05 peer client rejects a tampered response HMAC', async () => {
  const previousURL = process.env.SOUL_MESH_N01_URL;
  const previousSecret = process.env.SOUL_MESH_HMAC_SECRET;
  const previousFetch = globalThis.fetch;
  process.env.SOUL_MESH_N01_URL = 'http://n01.test/api/soul-mesh';
  process.env.SOUL_MESH_HMAC_SECRET = secret;
  const peer = await import('./peer-client');
  globalThis.fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as SoulMeshMessage;
    const signed = signCanonicalSoulMeshResponse(request, { ok: true }, 'response', secret);
    return new Response(JSON.stringify({ ...signed.message, nonce: signed.nonce, hmac: '0'.repeat(64) }), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  };
  try {
    await assert.rejects(() => peer.sendTo('N01', 'mesh.ping', {}), /SOUL_MESH_RESPONSE_HMAC_INVALID/);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousURL === undefined) delete process.env.SOUL_MESH_N01_URL;
    else process.env.SOUL_MESH_N01_URL = previousURL;
    if (previousSecret === undefined) delete process.env.SOUL_MESH_HMAC_SECRET;
    else process.env.SOUL_MESH_HMAC_SECRET = previousSecret;
  }
});


test('N05 peer client rejects an unsigned HTTP error before consulting status policy', async () => {
  const previousURL = process.env.SOUL_MESH_N01_URL;
  const previousSecret = process.env.SOUL_MESH_HMAC_SECRET;
  const previousFetch = globalThis.fetch;
  process.env.SOUL_MESH_N01_URL = 'http://n01.test/api/soul-mesh';
  process.env.SOUL_MESH_HMAC_SECRET = secret;
  const peer = await import('./peer-client');
  globalThis.fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as SoulMeshMessage;
    const signed = signCanonicalSoulMeshResponse(request, { code: 'remote-failure' }, 'error', secret);
    return new Response(JSON.stringify({ ...signed.message, hmac: '0'.repeat(64) }), {
      status: 400, headers: { 'content-type': 'application/json' },
    });
  };
  try {
    await assert.rejects(() => peer.sendTo('N01', 'mesh.ping', {}, 2000), /SOUL_MESH_RESPONSE_HMAC_INVALID/);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousURL === undefined) delete process.env.SOUL_MESH_N01_URL;
    else process.env.SOUL_MESH_N01_URL = previousURL;
    if (previousSecret === undefined) delete process.env.SOUL_MESH_HMAC_SECRET;
    else process.env.SOUL_MESH_HMAC_SECRET = previousSecret;
  }
});

test('N05 peer client reports a correctly authenticated HTTP error only after verification', async () => {
  const previousURL = process.env.SOUL_MESH_N01_URL;
  const previousSecret = process.env.SOUL_MESH_HMAC_SECRET;
  const previousFetch = globalThis.fetch;
  process.env.SOUL_MESH_N01_URL = 'http://n01.test/api/soul-mesh';
  process.env.SOUL_MESH_HMAC_SECRET = secret;
  const peer = await import('./peer-client');
  globalThis.fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as SoulMeshMessage;
    const signed = signCanonicalSoulMeshResponse(request, { code: 'remote-failure' }, 'error', secret);
    return new Response(JSON.stringify(signed.message), {
      status: 400, headers: { 'content-type': 'application/json' },
    });
  };
  try {
    await assert.rejects(() => peer.sendTo('N01', 'mesh.ping', {}, 2000), /SOUL_MESH_REMOTE_ERROR:N01:400/);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousURL === undefined) delete process.env.SOUL_MESH_N01_URL;
    else process.env.SOUL_MESH_N01_URL = previousURL;
    if (previousSecret === undefined) delete process.env.SOUL_MESH_HMAC_SECRET;
    else process.env.SOUL_MESH_HMAC_SECRET = previousSecret;
  }
});


test('N05 selects the dedicated N07 peer key for RGO request and response HMAC', async () => {
  const previousURL = process.env.SOUL_MESH_N07_URL;
  const previousSecret = process.env.SOUL_MESH_HMAC_SECRET;
  const previousPeerSecret = process.env.SOUL_MESH_PEER_KEY_N07;
  const previousFetch = globalThis.fetch;
  const sharedSecret = '0123456789abcdef0123456789abcdef';
  const peerSecret = 'n05-n07-exclusive-peer-secret-2026-32-byte';
  process.env.SOUL_MESH_N07_URL = 'http://n07.test/api/soul-mesh';
  process.env.SOUL_MESH_HMAC_SECRET = sharedSecret;
  process.env.SOUL_MESH_PEER_KEY_N07 = peerSecret;
  const peer = await import('./peer-client');

  globalThis.fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as SoulMeshMessage;
    const headers = new Headers(init?.headers);
    const nonce = String(headers.get('x-soul-mesh-nonce') ?? '');
    const suppliedHmac = String(headers.get('x-soul-mesh-hmac') ?? '');
    assert.equal(suppliedHmac, createHmac('sha256', peerSecret).update(canonicalRequest(request, nonce)).digest('hex'));
    const signed = signSoulMeshResponse(request, { accepted: true, finding_id: 'RGO-N05-001' }, 'response', peerSecret);
    return new Response(JSON.stringify({ ...signed.message, nonce: signed.nonce, hmac: signed.hmac }), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  };

  try {
    assert.equal(peer.getMeshSigningSecret('N07'), peerSecret);
    assert.equal(peer.getMeshSigningSecret('N01'), sharedSecret);
    const response = await peer.sendTo('N07', 'rgo.finding.ingest', { finding_id: 'RGO-N05-001' });
    assert.equal(response.source, 'N07');
    assert.equal(response.target, 'N05');
    assert.deepEqual(response.payload, { accepted: true, finding_id: 'RGO-N05-001' });
  } finally {
    globalThis.fetch = previousFetch;
    if (previousURL === undefined) delete process.env.SOUL_MESH_N07_URL;
    else process.env.SOUL_MESH_N07_URL = previousURL;
    if (previousSecret === undefined) delete process.env.SOUL_MESH_HMAC_SECRET;
    else process.env.SOUL_MESH_HMAC_SECRET = previousSecret;
    if (previousPeerSecret === undefined) delete process.env.SOUL_MESH_PEER_KEY_N07;
    else process.env.SOUL_MESH_PEER_KEY_N07 = previousPeerSecret;
  }
});

