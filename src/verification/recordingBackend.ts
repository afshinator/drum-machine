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
 * recreates, and Play -> Stop -> Play recreates). We preserve that: the engine
 * gets a new production backend instance per request, and each instance wraps it
 * in a recorder that appends to a SHARED evidence store so evidence accumulates
 * across recreations (F2).
 */
export type DiagnosticReader = () => {
  committedFrontierMs: number | null;
  anchorAudioMs: number | null;
};

export type EvidenceStore = {
  readonly requests: BackendDispatchRequest[];
  readonly outcomes: AdapterOutcome[];
  readonly edits: RevisionEditRecord[];
  readonly transitions: TransportTransition[];
  readonly errors: Array<{ readonly at: number; readonly message: string }>;
  setGetDocument(getDocument: () => MusicalDocument): void;
  recordTransition(transition: TransportTransition): void;
  observeRevision(diagnostics: {
    nowMs: number;
    committedFrontierMs: number | null;
    anchorAudioMs: number | null;
  }): void;
};

export function createEvidenceStore(): EvidenceStore {
  const requests: BackendDispatchRequest[] = [];
  const outcomes: AdapterOutcome[] = [];
  const edits: RevisionEditRecord[] = [];
  const transitions: TransportTransition[] = [];
  const errors: Array<{ at: number; message: string }> = [];
  let getDocument: (() => MusicalDocument) | null = null;
  let lastRevision: number | null = null;

  const observeRevision = (diagnostics: {
    nowMs: number;
    committedFrontierMs: number | null;
    anchorAudioMs: number | null;
  }): void => {
    if (!getDocument) return;
    const revision = getDocument().revision;
    if (lastRevision !== null && revision !== lastRevision) {
      edits.push({
        kind: 'edit',
        at: Date.now(),
        previousRevision: lastRevision,
        newRevision: revision,
        nowMs: diagnostics.nowMs,
        committedFrontierMs: diagnostics.committedFrontierMs,
        anchorAudioMs: diagnostics.anchorAudioMs,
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
      observeRevision({ nowMs: 0, committedFrontierMs: null, anchorAudioMs: null });
    },
    recordTransition: (t) => {
      transitions.push(t);
    },
    observeRevision,
  };
}

/**
 * Wrap a fresh production backend and record into the shared store. The engine
 * calls this via createBackend() to get a NEW backend each time; the store
 * accumulates across instances.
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
      store.observeRevision({ nowMs: inner.nowMs(), committedFrontierMs, anchorAudioMs });
      store.requests.push({ kind: 'request', at: Date.now(), event, requestedWhenMs: whenMs });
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
      });
      return outcome;
    },
    stopAllVoices: () => {
      inner.stopAllVoices();
    },
  };
}
