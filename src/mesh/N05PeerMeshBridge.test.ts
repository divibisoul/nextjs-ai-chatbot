import assert from 'node:assert/strict';
import test from 'node:test';
import { N05PeerMeshBridge } from './N05PeerMeshBridge';
import { signSoulMeshMessage, signSoulMeshResponse } from '@/lib/soul-mesh/SoulMeshHmac';

test('N05PeerMeshBridge uses the dedicated N07 key for request and response HMAC', async () => {
  const previousShared = process.env.SOUL_MESH_HMAC_SECRET;
  const previousPeer = process.env.SOUL_MESH_PEER_KEY_N07;
  const previousFetch = globalThis.fetch;
  const sharedSecret = '0123456789abcdef0123456789abcdef';
  const peerSecret = 'n05-bridge-n07-exclusive-peer-secret-32b';
  process.env.SOUL_MESH_HMAC_SECRET = sharedSecret;
  process.env.SOUL_MESH_PEER_KEY_N07 = peerSecret;

  globalThis.fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as Record<string, any>;
    const headers = new Headers(init?.headers);
    const nonce = String(headers.get('x-soul-mesh-nonce') ?? '');
    const signature = String(headers.get('x-soul-mesh-hmac') ?? '');
    assert.equal(nonce, request.nonce);
    assert.equal(signature, signSoulMeshMessage(request as never, peerSecret, nonce));

    const signed = signSoulMeshResponse(request as never, { accepted: true }, 'response', peerSecret);
    return new Response(JSON.stringify({ ...signed.message, nonce: signed.nonce, hmac: signed.hmac }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  try {
    const bridge = new N05PeerMeshBridge({
      peers: { N07: 'http://n07.test' },
      timeoutMs: 2000,
      retries: 0,
    });
    const result = await bridge.request('N07', 'rgo.finding.ingest', { finding_id: 'RGO-N05-BRIDGE-001' });
    assert.equal(result.peer, 'N07');
    assert.deepEqual(result.payload, { accepted: true });
  } finally {
    globalThis.fetch = previousFetch;
    if (previousShared === undefined) delete process.env.SOUL_MESH_HMAC_SECRET;
    else process.env.SOUL_MESH_HMAC_SECRET = previousShared;
    if (previousPeer === undefined) delete process.env.SOUL_MESH_PEER_KEY_N07;
    else process.env.SOUL_MESH_PEER_KEY_N07 = previousPeer;
  }
});
