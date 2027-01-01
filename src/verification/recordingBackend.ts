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
 * Production transport recovery semantics require `createBackend()` to return a
 * FRESH backend each time the engine requests one (initial resume failure then
 * recreates, and Play -> Stop -> Play recreates). We preserve that: each new
 * backend instance wraps a fresh production backend and appends to a SHARED
 * evidence store (F2).
 *
 * F3: document revision edits are observed at the actual publication boundary
 * by an explicit observeDocument() call (driven by the verification entry, not
 * from within scheduleVoice), so two edits are recorded as two distinct
 * observations with their own timestamps and transport context rather than
 * collapsing into one.
 */

export type DiagnosticReader = () => {
  committedFrontierMs: number | null;
  anchorAudioMs: number | null;
  nowMs: number;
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
  readonly edits: RevisionEditRecord[];
  readonly transitions: TransportTransition[];
  readonly errors: Array<{ readonly at: number; readonly message: string }>;
  setGetDocument(getDocument: () => MusicalDocument): void;
  setDiagnostics(read: DiagnosticReader): void;
  recordTransition(transition: TransportTransition): void;
  /** Observe the currently published document for a revision change (F3). */
  observeDocument(): void;
};

export function createEvidenceStore(): EvidenceStore {
  const requests: BackendDispatchRequest[] = [];
  const outcomes: AdapterOutcome[] = [];
  const edits: RevisionEditRecord[] = [];
  const transitions: TransportTransition[] = [];
  const errors: Array<{ at: number; message: string }> = [];
  let getDocument: (() => MusicalDocument) | null = null;
  let lastRevision: number | null = null;
  let readDiagnostics: DiagnosticReader = () => ({
    committedFrontierMs: null,
    anchorAudioMs: null,
    nowMs: 0,
  });

  const observeDocument = (): void => {
    if (!getDocument) return;
    const revision = getDocument().revision;
    if (lastRevision !== null && revision !== lastRevision) {
      const { committedFrontierMs, anchorAudioMs, nowMs } = readDiagnostics();
      edits.push({
        kind: 'edit',
        at: Date.now(),
        previousRevision: lastRevision,
        newRevision: revision,
        nowMs,
        committedFrontierMs,
        anchorAudioMs,
        revision,
      });
    }
    lastRevision = revision;
  };

  return {
    requests,
    outcomes,
    edits,
    transitions,
    errors,
    setGetDocument: (g) => {
      getDocument = g;
      lastRevision = g().revision;
    },
    setDiagnostics: (d) => {
      readDiagnostics = d;
    },
    recordTransition: (t) => {
      transitions.push(t);
    },
    observeDocument,
  };
}

/**
 * Wrap a fresh production backend and record schedule requests/outcomes into
 * the shared store. The engine calls this via createBackend() to get a NEW
 * backend each time; edit observation is NOT done here (F3: it is driven by
 * the verification entry via observeDocument at the publication boundary).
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
