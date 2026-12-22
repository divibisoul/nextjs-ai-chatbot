import assert from 'node:assert/strict';
import test from 'node:test';
import {
  signSoulMeshMessage,
  verifySoulMeshResponse,
} from './SoulMeshHmac';
import type { SoulMeshMessage } from './SoulMeshProtocol';

const secret = '01234567890123456789012345678901';

test('N05 modern HMAC matches the N07 Go canonicalWire golden vector', () => {
  const nonce = 'modern-vector-nonce';
  const message: SoulMeshMessage = {
    protocol: 'soul-mesh/1',
    contractVersion: '1.1.0',
    id: 'modern-vector-1',
    correlationId: 'modern-correlation',
    source: 'N05',
    target: 'N07',
    kind: 'request',
    capability: 'mesh.ping',
    payload: {
      z: '<tag>&',
      a: { '10': 'ten', '2': 'two', line: '\u2028' },
      floatLarge: 1e6,
      floatSmall: 1e-6,
      floatNegative: -1e-5,
    },
    timestamp: 1790000000000,
    meta: { runtime: 'nextjs-ai-chatbot', transport: 'HTTP', encoding: 'json', version: '1.1.0', nonce },
  };
  assert.equal(
    signSoulMeshMessage(message, secret, nonce),
    'f12d4c5ce11d417dc90f7bd2f264cd652690fc3b379d00c76ec98e43e34ef7f1',
  );
});

test('N05 verifies the N07 Go-signed legacy response golden vector', () => {
  const request: SoulMeshMessage = {
    protocol: 'soul-mesh/1',
    contractVersion: '1.1.0',
    id: 'request-vector',
    correlationId: 'modern-correlation',
    source: 'N05',
    target: 'N07',
    kind: 'request',
    capability: 'mesh.ping',
    payload: {},
    timestamp: Date.now(),
  };
  const nonce = 'legacy-vector-nonce';
  const response: SoulMeshMessage & { nonce: string; hmac: string } = {
    protocol: 'soul-mesh/1',
    contractVersion: '1.1.0',
    id: 'legacy-vector-response',
    correlationId: 'modern-correlation',
    source: 'N07',
    target: 'N05',
    kind: 'response',
    capability: 'mesh.ping',
    payload: {
      z: '<tag>&',
      a: { '10': 'ten', '2': 'two', line: '\u2028' },
      floatLarge: 1e6,
      floatSmall: 1e-6,
      floatNegative: -1e-5,
    },
    timestamp: 1790000000000,
    nonce,
    hmac: 'c0412e803c71acbbf9ea307565bb54d27f1abc78e9ffd671c0060be85fbfeb54',
  };
  assert.equal(verifySoulMeshResponse(request, response, secret, nonce, response.hmac, 1790000000000), true);
});
