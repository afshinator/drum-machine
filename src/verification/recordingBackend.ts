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
 * F3.1: document revision edits are observed at the actual document
 * publication boundary USED BY THE TRANSPORT: the getDocument provider is
 * wrapped so each transport read of the published document records any
 * revision change with the actual clock/frontier/anchor. No separate poller
 * claims exact publication. Initial document loading is distinguished from
 * editing by a 'load' observation.
 */

export type DiagnosticReader = () => {
  committedFrontierMs: number | null;
  anchorAudioMs: number | null;
  /** Transport playhead position (NOT audio-clock) at observation. */
  playheadMs: number;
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
  readonly errors: Array<{
    readonly at: number;
    readonly message: string;
    readonly correlationId?: number;
  }>;
  /** Register the raw getDocument; returns a WRAPPED getDocument that observes. */
  setGetDocument(getDocument: () => MusicalDocument): () => MusicalDocument;
  setDiagnostics(read: DiagnosticReader): void;
  recordTransition(transition: TransportTransition): void;
  /** The observed (wrapped) getDocument, for wiring into the transport. */
  readonly observedGetDocument: () => MusicalDocument;
};

export function createEvidenceStore(): EvidenceStore {
  const requests: BackendDispatchRequest[] = [];
  const outcomes: AdapterOutcome[] = [];
  const edits: RevisionEditRecord[] = [];
  const transitions: TransportTransition[] = [];
  const errors: Array<{ at: number; message: string; correlationId?: number }> = [];
  let rawGetDocument: (() => MusicalDocument) | null = null;
  let lastRevision: number | null = null;
  let firstRead = true;
  let readDiagnostics: DiagnosticReader = () => ({
    committedFrontierMs: null,
    anchorAudioMs: null,
    playheadMs: 0,
  });

  const recordPublish = (revision: number, previous: number | null): void => {
    const { committedFrontierMs, anchorAudioMs, playheadMs } = readDiagnostics();
    edits.push({
      kind: firstRead ? 'load' : 'edit',
      at: Date.now(),
      previousRevision: previous ?? 0,
      newRevision: revision,
      playheadMs,
      committedFrontierMs,
      anchorAudioMs,
      revision,
    });
    firstRead = false;
    lastRevision = revision;
  };

  const wrap =
    (getDocument: () => MusicalDocument): (() => MusicalDocument) =>
    () => {
      const doc = getDocument();
      const revision = doc.revision;
      if (lastRevision === null) {
        recordPublish(revision, null);
      } else if (revision !== lastRevision) {
        recordPublish(revision, lastRevision);
      }
      return doc;
    };

  return {
    requests,
    outcomes,
    edits,
    transitions,
    errors,
    get observedGetDocument(): () => MusicalDocument {
      if (!rawGetDocument) throw new Error('setGetDocument must be called first');
      return wrap(rawGetDocument);
    },
    setGetDocument: (g) => {
      rawGetDocument = g;
      const w = wrap(g);
      w(); // observe the initial published document (load)
      return w;
    },
    setDiagnostics: (d) => {
      readDiagnostics = d;
    },
    recordTransition: (t) => {
      transitions.push(t);
    },
  };
}

/**
 * Wrap a fresh production backend and record schedule requests/outcomes into
 * the shared store. The engine calls this via createBackend() to get a NEW
 * backend each time; document edit observation is handled by the wrapped
 * getDocument seam (F3.1), not here.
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
        // Correlate a scheduling error with its request (F3.3).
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
