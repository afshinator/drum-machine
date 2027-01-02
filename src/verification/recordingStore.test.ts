import type { ScheduleOutcome } from '../audio/audioBackend';
import { type MusicalDocument, parseDocument } from '../music/document';
import type { PlannedEvent } from '../planner/planner';
import { createEvidenceDocument } from './evidenceExport';
import { createEvidenceStore, createRecordingBackend } from './recordingBackend';

type Clock = { value: number };

function doc(revision: number): MusicalDocument {
  const r = parseDocument({
    version: 1,
    revision,
    tempo: { bpm: 120 },
    meter: { beatsPerBar: 4, beatUnit: 4 },
    lengthBeats: { numerator: 4, denominator: 1 },
    hits: [],
  });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.document;
}

function fakeBackend(clock: Clock) {
  return {
    prepare: () => {},
    nowMs: () => clock.value,
    resume: async () => {},
    close: async () => {},
    scheduleVoice: (_event: PlannedEvent, _whenMs: number): ScheduleOutcome => 'scheduled',
    stopAllVoices: () => {},
  };
}

const eventFixture: PlannedEvent = {
  occurrenceId: 'kick:0/1@cycle0',
  trackId: 'kick',
  position: { numerator: 0, denominator: 1 },
  cycle: 0,
  onsetMs: 0,
};

describe('evidence recording + export mechanism (T7A F3)', () => {
  it('records dispatch requests distinctly from adapter outcomes', () => {
    const clock: Clock = { value: 0 };
    const store = createEvidenceStore();
    const backend = createRecordingBackend(
      fakeBackend(clock) as Parameters<typeof createRecordingBackend>[0],
      store,
      () => doc(5),
      () => ({ committedFrontierMs: 250, anchorAudioMs: 100, playheadMs: 0 }),
    );

    const outcome = backend.scheduleVoice(eventFixture, 100);

    expect(outcome).toBe('scheduled');
    // Requests and outcomes are distinct arrays (F3).
    expect(store.requests).toHaveLength(1);
    expect(store.requests[0]).toMatchObject({ kind: 'request', requestedWhenMs: 100 });
    expect(store.outcomes).toHaveLength(1);
    expect(store.outcomes[0]).toMatchObject({
      kind: 'outcome',
      outcome: 'scheduled',
      nowMs: 0,
      revision: 5,
      committedFrontierMs: 250,
      anchorAudioMs: 100,
    });
    // Request carries the full planned event (occurrence identity).
    expect(store.requests[0]?.event).toEqual(eventFixture);
    // Request and outcome are correlated by a shared id (F3).
    expect(store.requests[0]?.correlationId).toBeGreaterThan(0);
    expect(store.outcomes[0]?.correlationId).toBe(store.requests[0]?.correlationId);
  });

  it('records published document observations via the publication seam (F3.1 unit)', () => {
    const store = createEvidenceStore();
    store.setDiagnostics(() => ({
      committedFrontierMs: 1250,
      anchorAudioMs: 990,
      playheadMs: 1010,
    }));

    // Two distinct published revisions before any transport read must both be
    // recorded (F3.1). The seam records each publication as it happens.
    store.recordDocumentPublication(doc(5), 'load');
    store.recordDocumentPublication(doc(6), 'edit');
    store.recordDocumentPublication(doc(7), 'edit');

    expect(store.edits).toHaveLength(3);
    expect(store.edits[0]).toMatchObject({ kind: 'load', revision: 5 });
    expect(store.edits[1]).toMatchObject({ kind: 'edit', revision: 6 });
    expect(store.edits[2]).toMatchObject({ kind: 'edit', revision: 7 });
    // Each records the full published document identity (F3.1).
    expect(store.edits[1]?.document.revision).toBe(6);
    expect(store.edits[1]).toMatchObject({
      committedFrontierMs: 1250,
      anchorAudioMs: 990,
      playheadMs: 1010,
    });
  });

  it('produces a serializable evidence document with all required sections', () => {
    const store = createEvidenceStore();
    const evidence = createEvidenceDocument({
      store,
      build: {
        commit: 'abc123',
        packageName: 'com.afshin.drummachine',
        versionName: '0.1.0',
        platform: 'android',
      },
      runId: 't7a-1',
      runStartedAt: 1000,
      phaseId: 't7a-phase',
      storage: {
        before: 'before-payload',
        after: 'after-payload',
        calls: [{ kind: 'save', at: 1, ok: true }],
        faultActive: 'off',
      },
    });
    const parsed: unknown = JSON.parse(JSON.stringify(evidence));
    const obj = parsed as Record<string, unknown>;
    expect(obj.schema).toBe('t7a-verification-evidence');
    expect((obj.build as Record<string, unknown>).commit).toBe('abc123');
    expect((obj.run as Record<string, unknown>).id).toBe('t7a-1');
    expect((obj.storage as Record<string, unknown>).before).toBe('before-payload');
    expect((obj.audio as Record<string, unknown>).requests).toBeDefined();
    expect((obj.audio as Record<string, unknown>).outcomes).toBeDefined();
    expect((obj.audio as Record<string, unknown>).edits).toBeDefined();
  });

  it('correlates a scheduling error with its request (F3.3)', () => {
    const clock: Clock = { value: 0 };
    const store = createEvidenceStore();
    const failing = {
      prepare: () => {},
      nowMs: () => clock.value,
      resume: async () => {},
      close: async () => {},
      scheduleVoice: () => {
        throw new Error('adapter boom');
      },
      stopAllVoices: () => {},
    };
    const backend = createRecordingBackend(
      failing as Parameters<typeof createRecordingBackend>[0],
      store,
      () => doc(5),
      () => ({ committedFrontierMs: null, anchorAudioMs: null, playheadMs: 0 }),
    );

    expect(() => backend.scheduleVoice(eventFixture, 100)).toThrow('adapter boom');

    expect(store.requests).toHaveLength(1);
    expect(store.requests[0]?.correlationId).toBeGreaterThan(0);
    // A failed schedule correlates its error to the request (F3.3).
    expect(store.errors).toHaveLength(1);
    expect(store.errors[0]).toMatchObject({ message: 'adapter boom' });
    expect(store.errors[0]?.correlationId).toBe(store.requests[0]?.correlationId);
    // No outcome is recorded for a throwing schedule.
    expect(store.outcomes).toHaveLength(0);
  });
});
