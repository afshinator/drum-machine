import type { VerificationEvidence } from './evidenceTypes';
import type { EvidenceStore } from './recordingBackend';

/**
 * Builds the full T7A verification evidence document from the shared store +
 * storage payloads. Shared so the serialization path is exercised by tests.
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
  readonly storage: {
    readonly before: string | null;
    readonly after: string | null;
    readonly calls: Array<{
      readonly kind: 'save' | 'load' | 'faultOn' | 'faultOff';
      readonly at: number;
      readonly ok: boolean;
      readonly detail?: string;
    }>;
    readonly faultActive: boolean;
  };
}): VerificationEvidence {
  return {
    schema: 't7a-verification-evidence',
    schemaVersion: 1,
    build: opts.build,
    run: { startedAt: Date.now(), id: opts.runId },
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
