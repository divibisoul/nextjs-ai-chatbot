import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createN05RgoMeshMessage, deriveRgoDual, validateRgoFinding } from './RgoFinding';

const base = {
  schema_version: '1.0.0' as const,
  finding_id: 'n05-1',
  object_id: 'o1',
  timestamp: new Date().toISOString(),
  correlation_id: 'c1',
  trace_id: 't1',
  source: { system: 'N05', module: 'test', version: '1.0.0' },
  epistemic: { mode: 'INSPECTION' as const, verification_state: 'VERIFIED' as const },
  actionability: { status: 'ACTIONABLE' as const },
  failure: { type: 'BUG', description: 'test', nature: 'functional' },
  correction_boundary: { problem_to_resolve: 'test', required_property: 'validation' },
  dual: { status: 'UNRESOLVED' as const },
  evidence: [{ id: 'e1', kind: 'test', ref: 'test://rgo' }],
  provenance: { origin: 'test', input_hash: 'sha256:test' },
};

test('N05 derives a dual only when both correction-boundary fields exist', () => {
  assert.equal(deriveRgoDual(base).dual.status, 'DERIVED_FROM_CONTRACT');
  const unresolved = deriveRgoDual({
    ...base,
    correction_boundary: { problem_to_resolve: '', required_property: 'validation' },
  });
  assert.deepEqual(unresolved.dual, { status: 'UNRESOLVED' });
});

test('N05 emits the exact canonical Go wire shape while preserving local compatibility', () => {
  const canonical = validateRgoFinding(base);
  assert.equal(canonical.failure.title, '');
  assert.equal(canonical.correction_boundary.required_property, 'validation');
  assert.deepEqual(canonical.capability, {});
  const msg = createN05RgoMeshMessage(base);
  assert.equal(msg.source, 'N05');
  assert.equal(msg.target, 'N07');
  assert.equal(msg.capability, 'rgo.finding.ingest');
  assert.equal(msg.correlationId, 'c1');
  assert.equal(msg.meta?.traceId, 't1');
  assert.equal(msg.payload.dual.status, 'DERIVED_FROM_CONTRACT');
});

test('N05 rejects invalid timestamp and enum values', () => {
  assert.throws(() => validateRgoFinding({ ...base, timestamp: 'yesterday' }), /RGO_TIMESTAMP_INVALID/);
  assert.throws(() => validateRgoFinding({ ...base, actionability: { status: 'MAYBE' } as never }), /RGO_ACTIONABILITY_INVALID/);
  assert.throws(() => validateRgoFinding({ ...base, epistemic: { mode: 'MAGIC', verification_state: 'VERIFIED' } as never }), /RGO_EPISTEMIC_MODE_INVALID/);
});

test('N05 rejects malformed evidence and inconsistent derived duals', () => {
  assert.throws(() => validateRgoFinding({ ...base, evidence: [{ id: '', kind: 'test', ref: 'test://rgo' }] }), /RGO_EVIDENCE_REF_INVALID/);
  assert.throws(() => validateRgoFinding({
    ...base,
    dual: { status: 'DERIVED_FROM_CONTRACT', property: 'different', evidence_refs: ['e1'] },
  }), /RGO_DUAL_PROPERTY_MISMATCH/);
  assert.throws(() => validateRgoFinding({
    ...base,
    dual: { status: 'DERIVED_FROM_CONTRACT', property: 'validation', evidence_refs: ['wrong'] },
  }), /RGO_DUAL_EVIDENCE_MISMATCH/);
});

test('N05 leaves a dual unresolved rather than inventing a missing correction boundary', () => {
  const unresolved = deriveRgoDual({
    ...base,
    correction_boundary: { problem_to_resolve: 'test', required_property: '' },
  });
  assert.equal(unresolved.dual.status, 'UNRESOLVED');
  assert.equal(unresolved.dual.property, undefined);
});

test('N05 adapter emits the shared N07 canonical golden fixture unchanged', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/valid-envelope-1.0.0.json', import.meta.url), 'utf8'));
  const message = createN05RgoMeshMessage(fixture);
  assert.deepEqual(JSON.parse(JSON.stringify(message.payload)), fixture);
});
