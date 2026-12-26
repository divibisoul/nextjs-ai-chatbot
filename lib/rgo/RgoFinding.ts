import { createSoulMeshMessage, type SoulMeshMessage, type SoulNucleus } from '../soul-mesh/SoulMeshProtocol';

export interface RgoEvidenceRef { id: string; kind: string; ref: string; }
export interface RgoFinding {
  schema_version: '1.0.0';
  finding_id: string;
  object_id: string;
  timestamp: string;
  correlation_id: string;
  trace_id: string;
  source: { system: string; module: string; version: string };
  epistemic: { mode: 'EXECUTION'|'INSPECTION'|'INFERENCE'|'EXTERNAL'; verification_state: 'VERIFIED'|'UNVERIFIED'|'INCONCLUSIVE' };
  actionability: { status: 'ACTIONABLE'|'NON_ACTIONABLE'|'INFORMATIONAL'|'DUPLICATE'|'INCONCLUSIVE'|'UNDEFINED'; reason?: string };
  failure: { type: string; description: string; nature: string; title?: string; cause?: string; impact?: string };
  correction_boundary: { problem_to_resolve: string; required_property?: string };
  dual: { status: 'DERIVED_FROM_CONTRACT'|'UNRESOLVED'|'NOT_APPLICABLE'; property?: string; evidence_refs?: string[] };
  capability?: { id?: string; state?: 'DERIVED'|'IMPLEMENTED'|'TESTED'|'VALIDATED'|'PROMOTABLE'|'PROMOTED' };
  evidence: RgoEvidenceRef[];
  extensions?: Record<string, unknown>;
  provenance: { origin: string; parent_ids?: string[]; input_hash: string };
}

/** Exact JSON wire shape emitted by the canonical N07 Go Envelope. */
export type CanonicalRgoFinding = Omit<RgoFinding, 'failure'|'correction_boundary'|'capability'> & {
  failure: { type: string; title: string; description: string; nature: string; cause?: string; impact?: string };
  correction_boundary: { problem_to_resolve: string; required_property: string };
  capability: { id?: string; state?: 'DERIVED'|'IMPLEMENTED'|'TESTED'|'VALIDATED'|'PROMOTABLE'|'PROMOTED' };
};

const EPISTEMIC_MODES = ['EXECUTION', 'INSPECTION', 'INFERENCE', 'EXTERNAL'] as const;
const VERIFICATION_STATES = ['VERIFIED', 'UNVERIFIED', 'INCONCLUSIVE'] as const;
const ACTIONABILITY_STATES = ['ACTIONABLE', 'NON_ACTIONABLE', 'INFORMATIONAL', 'DUPLICATE', 'INCONCLUSIVE', 'UNDEFINED'] as const;
const DUAL_STATES = ['DERIVED_FROM_CONTRACT', 'UNRESOLVED', 'NOT_APPLICABLE'] as const;
const CAPABILITY_STATES = ['DERIVED', 'IMPLEMENTED', 'TESTED', 'VALIDATED', 'PROMOTABLE', 'PROMOTED'] as const;

function required(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isRfc3339(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (!/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?(?:Z|[+-]\\d{2}:\\d{2})$/.test(value)) return false;
  return Number.isFinite(Date.parse(value));
}

/**
 * Normalize compatibility fields to the canonical Go JSON shape and validate
 * the same semantic invariants enforced by rgo.Envelope.Validate().
 */
export function validateRgoFinding(f: RgoFinding): CanonicalRgoFinding {
  if (!f || f.schema_version !== '1.0.0') throw new Error('RGO_SCHEMA_VERSION_UNSUPPORTED');
  if (!required(f.finding_id) || !required(f.object_id)) throw new Error('RGO_ID_REQUIRED');
  if (!isRfc3339(f.timestamp)) throw new Error('RGO_TIMESTAMP_INVALID');
  if (!required(f.correlation_id) || !required(f.trace_id)) throw new Error('RGO_CORRELATION_TRACE_REQUIRED');
  if (!required(f.source?.system) || !required(f.source?.module) || !required(f.source?.version)) throw new Error('RGO_SOURCE_REQUIRED');
  if (!(EPISTEMIC_MODES as readonly unknown[]).includes(f.epistemic?.mode)) throw new Error('RGO_EPISTEMIC_MODE_INVALID');
  if (!(VERIFICATION_STATES as readonly unknown[]).includes(f.epistemic?.verification_state)) throw new Error('RGO_EPISTEMIC_VERIFICATION_INVALID');
  if (!(ACTIONABILITY_STATES as readonly unknown[]).includes(f.actionability?.status)) throw new Error('RGO_ACTIONABILITY_INVALID');
  if (!required(f.failure?.type) || !required(f.failure?.description) || !required(f.failure?.nature)) throw new Error('RGO_FAILURE_REQUIRED');
  if (!(DUAL_STATES as readonly unknown[]).includes(f.dual?.status)) throw new Error('RGO_DUAL_STATUS_INVALID');
  if (f.capability?.state !== undefined && !(CAPABILITY_STATES as readonly unknown[]).includes(f.capability.state)) throw new Error('RGO_CAPABILITY_STATE_INVALID');
  if (!Array.isArray(f.evidence) || f.evidence.length === 0) throw new Error('RGO_EVIDENCE_REQUIRED');
  for (const ev of f.evidence) {
    if (!required(ev?.id) || !required(ev?.kind) || !required(ev?.ref)) throw new Error('RGO_EVIDENCE_REF_INVALID');
  }
  if (!required(f.provenance?.origin) || !required(f.provenance?.input_hash)) throw new Error('RGO_PROVENANCE_REQUIRED');

  const canonical: CanonicalRgoFinding = {
    ...f,
    failure: { ...f.failure, title: f.failure.title ?? '' },
    correction_boundary: { problem_to_resolve: f.correction_boundary?.problem_to_resolve ?? '', required_property: f.correction_boundary?.required_property ?? '' },
    dual: { ...f.dual },
    capability: { ...(f.capability ?? {}) },
  };

  if (canonical.dual.status === 'DERIVED_FROM_CONTRACT') {
    if (!required(canonical.correction_boundary.problem_to_resolve) || !required(canonical.correction_boundary.required_property) || !required(canonical.dual.property)) {
      throw new Error('RGO_DUAL_DERIVATION_REQUIRED');
    }
    if (canonical.dual.property !== canonical.correction_boundary.required_property) throw new Error('RGO_DUAL_PROPERTY_MISMATCH');
    const ids = canonical.evidence.map(ev => ev.id);
    if (!Array.isArray(canonical.dual.evidence_refs) || canonical.dual.evidence_refs.length !== ids.length || canonical.dual.evidence_refs.some((id, index) => id !== ids[index])) {
      throw new Error('RGO_DUAL_EVIDENCE_MISMATCH');
    }
  }

  return canonical;
}

export function deriveRgoDual(f: RgoFinding): CanonicalRgoFinding {
  const canonical = validateRgoFinding(f);
  if (!required(canonical.correction_boundary.problem_to_resolve) || !required(canonical.correction_boundary.required_property)) {
    return { ...canonical, dual: { status: 'UNRESOLVED' } };
  }
  return {
    ...canonical,
    dual: {
      status: 'DERIVED_FROM_CONTRACT',
      property: canonical.correction_boundary.required_property,
      evidence_refs: canonical.evidence.map(e => e.id),
    },
  };
}

export function createN05RgoMeshMessage(f: RgoFinding, target: SoulNucleus = 'N07'): SoulMeshMessage<CanonicalRgoFinding> {
  const normalized = deriveRgoDual(f);
  return createSoulMeshMessage({
    source: 'N05',
    target,
    kind: 'event',
    capability: 'rgo.finding.ingest',
    correlationId: normalized.correlation_id,
    payload: normalized,
    meta: { runtime: 'nextjs-ai-chatbot', transport: 'IN_PROCESS', version: '1.0.0', traceId: normalized.trace_id },
  });
}
