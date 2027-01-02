import type { ScheduleOutcome, TransportSnapshot } from '../audio/audioBackend';
import type { MusicalDocument } from '../music/document';
import type { PlannedEvent } from '../planner/planner';

/** A scheduling REQUEST issued by the transport engine to the audio backend. */
export type BackendDispatchRequest = {
  readonly kind: 'request';
  readonly at: number;
  readonly event: PlannedEvent;
  readonly requestedWhenMs: number;
  readonly correlationId: number;
};

/** The ADAPTER OUTCOME for a request (source.start, or skipped) plus timing. */
export type AdapterOutcome = {
  readonly kind: 'outcome';
  readonly at: number;
  readonly outcome: ScheduleOutcome;
  readonly nowMs: number;
  readonly revision: number;
  readonly committedFrontierMs: number | null;
  readonly anchorAudioMs: number | null;
  readonly correlationId: number;
};

/** A published document state observed at the committed publication boundary. */
export type RevisionEditRecord = {
  readonly kind: 'edit' | 'load';
  readonly at: number;
  readonly previousRevision: number;
  readonly newRevision: number;
  /** Transport playhead position at observation (NOT audio-clock). */
  readonly playheadMs: number;
  readonly committedFrontierMs: number | null;
  readonly anchorAudioMs: number | null;
  readonly revision: number;
  /** The published MusicalDocument identity (changed hits, meter, revision). */
  readonly document: MusicalDocument;
};

/** A real transport transition (play/pause/resume/stop/dispose/snapshot) with playhead position. */
export type TransportTransition = {
  readonly kind: 'play' | 'pause' | 'resume' | 'stop' | 'dispose' | 'snapshot';
  readonly at: number;
  readonly positionMs: number;
  readonly snapshot?: TransportSnapshot;
};

/** Full verification evidence document (F3 export schema). */
export type VerificationEvidence = {
  readonly schema: 't7a-verification-evidence';
  readonly schemaVersion: 1;
  readonly build: {
    readonly commit: string;
    readonly packageName: string;
    readonly versionName: string;
    readonly versionCode?: number;
    readonly platform: string;
    readonly osVersion?: string;
    readonly deviceModel?: string;
  };
  readonly run: {
    readonly startedAt: number;
    readonly id: string;
    /** Stable common test-run/phase id so before/after-restart exports correlate. */
    readonly phaseId: string;
  };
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
  readonly audio: {
    readonly requests: BackendDispatchRequest[];
    readonly outcomes: AdapterOutcome[];
    readonly edits: RevisionEditRecord[];
    readonly transitions: TransportTransition[];
    readonly errors: Array<{
      readonly at: number;
      readonly message: string;
      readonly correlationId?: number;
    }>;
  };
};
