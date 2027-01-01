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
    store.setGetDocument(() => doc(5));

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

  it('observes edits at the transport document-publication boundary via the wrapped getDocument (F3.1)', () => {
    const store = createEvidenceStore();
    let current = doc(5);
    store.setDiagnostics(() => ({
      committedFrontierMs: 1250,
      anchorAudioMs: 990,
      playheadMs: 1010,
    }));
    // The wrapped getDocument is what the transport calls (integration seam).
    const observed = store.setGetDocument(() => current);

    // Initial publication is a LOAD, not an edit.
    expect(store.edits).toHaveLength(1);
    expect(store.edits[0]).toMatchObject({ kind: 'load', revision: 5 });

    // First edit: revision 5 -> 6, observed when the transport reads the doc.
    current = doc(6);
    observed();
    observed(); // reading the same published doc again is not a new edit

    // Second edit: revision 6 -> 7, a SEPARATE observation via the seam.
    current = doc(7);
    observed();

    const edits = store.edits.filter((e) => e.kind === 'edit');
    expect(edits).toHaveLength(2);
    expect(edits[0]).toMatchObject({
      kind: 'edit',
      previousRevision: 5,
      newRevision: 6,
      committedFrontierMs: 1250,
      anchorAudioMs: 990,
      playheadMs: 1010,
      revision: 6,
    });
    expect(edits[1]).toMatchObject({ previousRevision: 6, newRevision: 7 });
  });

  it('produces a serializable evidence document with all required sections', () => {
    const store = createEvidenceStore();
    store.setGetDocument(() => doc(4));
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
    store.setGetDocument(() => doc(5));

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
