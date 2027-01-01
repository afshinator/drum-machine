import type { VerificationEvidence } from './evidenceTypes';
import type { EvidenceStore } from './recordingBackend';

/**
 * Builds the full T7A verification evidence document from the shared store +
 * storage payloads. Shared so the serialization path is exercised by tests.
 *
 * F3.2 identity: `runStartedAt` is supplied once (constant across exports, not
 * recomputed per export); `phaseId` is a stable, externally documented common
 * test-run id so before/after-restart exports correlate without a new
 * persistence subsystem. `build.commit` is the exact build SHA, documented by
 * the operator/build workflow (not fabricated at runtime).
 */

export type EvidenceResource = {
  readonly commit: string;
  readonly packageName: string;
  readonly versionName: string;
  readonly versionCode?: number;
  readonly platform: string;
  readonly osVersion?: string;
  readonly deviceModel?: string;
};

export function createEvidenceDocument(opts: {
  readonly store: EvidenceStore;
  readonly build: EvidenceResource;
  readonly runId: string;
  readonly runStartedAt: number;
  readonly phaseId: string;
  readonly storage: {
    readonly before: string | null;
    readonly after: string | null;
    readonly calls: Array<{
      readonly kind: 'save' | 'load' | 'faultOn' | 'faultOff' | 'faultStatus';
      readonly at: number;
      readonly ok: boolean;
      readonly detail?: string;
    }>;
    readonly faultActive: 'on' | 'off' | 'unknown';
  };
}): VerificationEvidence {
  return {
    schema: 't7a-verification-evidence',
    schemaVersion: 1,
    build: opts.build,
    run: { startedAt: opts.runStartedAt, id: opts.runId, phaseId: opts.phaseId },
    storage: opts.storage,
    audio: {
      requests: opts.store.requests,
      outcomes: opts.store.outcomes,
      edits: opts.store.edits,
      transitions: opts.store.transitions,
      errors: opts.store.errors,
    },
  };
}
