import type { AudioBackend, ScheduleOutcome, TransportSnapshot } from '../audio/audioBackend';
import type { MusicalDocument } from '../music/document';
import type { PlannedEvent } from '../planner/planner';

/**
 * Verification-only recording proxy around the real production audio backend.
 * Isolated to the verification entry point; the production bundle never imports
 * this module. Distinguishes the engine's scheduling REQUEST (the transport
 * engine invoking this proxy with a planned event + requested when) from the
 * ADAPTER OUTCOME returned by the underlying backend (a real source.start for
 * the request, or 'skipped'). Captures runtime document revision and edit
 * timestamps by observing the same getDocument the engine plans from.
 */

export type SchedulerRequest = {
  readonly kind: 'request';
  readonly at: number;
  readonly event: PlannedEvent;
  readonly requestedWhenMs: number;
};

export type AdapterOutcome = {
  readonly kind: 'outcome';
  readonly at: number;
  readonly outcome: ScheduleOutcome;
  readonly nowMs: number;
  readonly revision: number;
  readonly committedFrontierMs: number | null;
  readonly anchorAudioMs: number | null;
};

export type RevisionEditRecord = {
  readonly kind: 'edit';
  readonly at: number;
  readonly previousRevision: number;
  readonly newRevision: number;
};

export type TransportLifecycleRecord = {
  readonly kind: 'play' | 'pause' | 'resume' | 'stop' | 'dispose' | 'snapshot';
  readonly at: number;
  readonly snapshot?: TransportSnapshot;
};

export type RecordingAudioBackend = AudioBackend & {
  readonly requests: SchedulerRequest[];
  readonly outcomes: AdapterOutcome[];
  readonly edits: RevisionEditRecord[];
  readonly lifecycle: TransportLifecycleRecord[];
  readonly setGetDocument: (getDocument: () => MusicalDocument) => void;
  readonly setDiagnostics: (
    read: () => { committedFrontierMs: number | null; anchorAudioMs: number | null },
  ) => void;
};

export function createRecordingBackend(inner: AudioBackend): RecordingAudioBackend {
  const requests: SchedulerRequest[] = [];
  const outcomes: AdapterOutcome[] = [];
  const edits: RevisionEditRecord[] = [];
  const lifecycle: TransportLifecycleRecord[] = [];
  let getDocument: (() => MusicalDocument) | null = null;
  let lastRevision: number | null = null;
  let readDiagnostics: () => {
    committedFrontierMs: number | null;
    anchorAudioMs: number | null;
  } = () => ({ committedFrontierMs: null, anchorAudioMs: null });

  const track = (kind: TransportLifecycleRecord['kind'], snapshot?: TransportSnapshot): void => {
    lifecycle.push(
      snapshot === undefined ? { kind, at: Date.now() } : { kind, at: Date.now(), snapshot },
    );
  };

  const observeRevision = (): void => {
    if (!getDocument) return;
    const revision = getDocument().revision;
    if (lastRevision !== null && revision !== lastRevision) {
      edits.push({
        kind: 'edit',
        at: Date.now(),
        previousRevision: lastRevision,
        newRevision: revision,
      });
    }
    lastRevision = revision;
  };

  return {
    requests,
    outcomes,
    edits,
    lifecycle,
    setGetDocument: (g) => {
      getDocument = g;
      observeRevision();
    },
    setDiagnostics: (d) => {
      readDiagnostics = d;
    },
    prepare: () => inner.prepare(),
    nowMs: () => inner.nowMs(),
    resume: async () => {
      track('play');
      await inner.resume();
    },
    close: async () => {
      track('dispose');
      await inner.close();
    },
    scheduleVoice: (event: PlannedEvent, whenMs: number): ScheduleOutcome => {
      observeRevision();
      const requestAt = Date.now();
      const outcome = inner.scheduleVoice(event, whenMs);
      const { committedFrontierMs, anchorAudioMs } = readDiagnostics();
      requests.push({ kind: 'request', at: requestAt, event, requestedWhenMs: whenMs });
      outcomes.push({
        kind: 'outcome',
        at: Date.now(),
        outcome,
        nowMs: inner.nowMs(),
        revision: getDocument?.().revision ?? lastRevision ?? 0,
        committedFrontierMs,
        anchorAudioMs,
      });
      return outcome;
    },
    stopAllVoices: () => {
      track('stop');
      inner.stopAllVoices();
    },
  };
}
