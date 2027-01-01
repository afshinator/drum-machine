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
      () => ({ committedFrontierMs: 250, anchorAudioMs: 100 }),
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
  });

  it('records edits at the committed edit boundary with revision delta', () => {
    const store = createEvidenceStore();
    let current = doc(5);
    store.setGetDocument(() => current);

    // Simulate an edit: revision advances from 5 to 6, at the committed edit
    // boundary with audio-clock/frontier/anchor context (F3).
    current = doc(6);
    store.observeRevision({ nowMs: 1000, committedFrontierMs: 1250, anchorAudioMs: 990 });
    store.observeRevision({ nowMs: 1000, committedFrontierMs: 1250, anchorAudioMs: 990 }); // idempotent

    expect(store.edits).toHaveLength(1);
    expect(store.edits[0]).toMatchObject({
      kind: 'edit',
      previousRevision: 5,
      newRevision: 6,
      nowMs: 1000,
      committedFrontierMs: 1250,
      anchorAudioMs: 990,
      revision: 6,
    });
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
      storage: {
        before: 'before-payload',
        after: 'after-payload',
        calls: [{ kind: 'save', at: 1, ok: true }],
        faultActive: false,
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
});
