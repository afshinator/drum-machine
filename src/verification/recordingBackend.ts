import type { AudioBackend, ScheduleOutcome } from '../audio/audioBackend';
import type { MusicalDocument } from '../music/document';
import type { PlannedEvent } from '../planner/planner';
import type {
  AdapterOutcome,
  BackendDispatchRequest,
  RevisionEditRecord,
  TransportTransition,
} from './evidenceTypes';

/**
 * Verification-only evidence store + per-backend-instance recorder.
 *
 * F3.1: document publication is recorded via a narrowly scoped optional seam in
 * PatternGrid (onDocumentPublished), invoked at the committed publication
 * boundary by the actual edit/load handlers — NOT by a getDocument wrapper or
 * poller. Each published document (load or edit) is recorded with its document
 * identity and the transport playhead/frontier/anchor at that boundary.
 *
 * Production transport recovery semantics still require createBackend() to
 * return a FRESH backend per request (F2); each new backend wraps a fresh
 * production backend and appends to this shared evidence store.
 */

export type DiagnosticReader = () => {
  committedFrontierMs: number | null;
  anchorAudioMs: number | null;
  /** Transport playhead position (NOT audio-clock) at observation. */
  playheadMs: number;
};

export type PublishedRecord = RevisionEditRecord & {
  readonly document: MusicalDocument;
};

let nextCorrelationIdValue = 1;
export function nextCorrelationId(): number {
  const value = nextCorrelationIdValue;
  nextCorrelationIdValue += 1;
  return value;
}

export type EvidenceStore = {
  readonly requests: BackendDispatchRequest[];
  readonly outcomes: AdapterOutcome[];
  readonly edits: PublishedRecord[];
  readonly transitions: TransportTransition[];
  readonly errors: Array<{
    readonly at: number;
    readonly message: string;
    readonly correlationId?: number;
  }>;
  setDiagnostics(read: DiagnosticReader): void;
  recordTransition(transition: TransportTransition): void;
  /** Record a committed document publication (load or edit) at the seam. */
  recordDocumentPublication(document: MusicalDocument, source: 'load' | 'edit'): void;
};

export function createEvidenceStore(): EvidenceStore {
  const requests: BackendDispatchRequest[] = [];
  const outcomes: AdapterOutcome[] = [];
  const edits: PublishedRecord[] = [];
  const transitions: TransportTransition[] = [];
  const errors: Array<{ at: number; message: string; correlationId?: number }> = [];
  let readDiagnostics: DiagnosticReader = () => ({
    committedFrontierMs: null,
    anchorAudioMs: null,
    playheadMs: 0,
  });
  let lastRevision: number | null = null;

  return {
    requests,
    outcomes,
    edits,
    transitions,
    errors,
    setDiagnostics: (d) => {
      readDiagnostics = d;
    },
    recordTransition: (t) => {
      transitions.push(t);
    },
    recordDocumentPublication: (document, source) => {
      const revision = document.revision;
      const { committedFrontierMs, anchorAudioMs, playheadMs } = readDiagnostics();
      edits.push({
        kind: source,
        at: Date.now(),
        previousRevision: lastRevision ?? 0,
        newRevision: revision,
        playheadMs,
        committedFrontierMs,
        anchorAudioMs,
        revision,
        document,
      });
      lastRevision = revision;
    },
  };
}

/**
 * Wrap a fresh production backend and record schedule requests/outcomes into
 * the shared store. The engine calls this via createBackend() to get a NEW
 * backend each time. Document publication is recorded by the onDocumentPublished
 * seam (F3.1), not here.
 */
export function createRecordingBackend(
  inner: AudioBackend,
  store: EvidenceStore,
  getDocument: () => MusicalDocument,
  readDiagnostics: DiagnosticReader,
): AudioBackend {
  return {
    prepare: () => inner.prepare(),
    nowMs: () => inner.nowMs(),
    resume: async () => {
      try {
        await inner.resume();
      } catch (error) {
        store.errors.push({
          at: Date.now(),
          message: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
    },
    close: async () => {
      await inner.close();
    },
    scheduleVoice: (event: PlannedEvent, whenMs: number): ScheduleOutcome => {
      const { committedFrontierMs, anchorAudioMs } = readDiagnostics();
      const correlationId = nextCorrelationId();
      store.requests.push({
        kind: 'request',
        at: Date.now(),
        event,
        requestedWhenMs: whenMs,
        correlationId,
      });
      let outcome: ScheduleOutcome;
      try {
        outcome = inner.scheduleVoice(event, whenMs);
      } catch (error) {
        store.errors.push({
          at: Date.now(),
          message: error instanceof Error ? error.message : String(error),
          correlationId,
        });
        throw error;
      }
      store.outcomes.push({
        kind: 'outcome',
        at: Date.now(),
        outcome,
        nowMs: inner.nowMs(),
        revision: getDocument().revision,
        committedFrontierMs,
        anchorAudioMs,
        correlationId,
      });
      return outcome;
    },
    stopAllVoices: () => {
      inner.stopAllVoices();
    },
  };
}
