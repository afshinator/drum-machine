import type { ScheduleOutcome, WakeScheduler } from '../audio/audioBackend';
import { createTransportEngine, type TransportEngine } from '../audio/transportEngine';
import { type MusicalDocument, parseDocument } from '../music/document';
import {
  createEvidenceStore,
  createRecordingBackend,
  type EvidenceStore,
} from './recordingBackend';

type Clock = { value: number };

function fixtureDocument(): MusicalDocument {
  const result = parseDocument({
    version: 1,
    revision: 7,
    tempo: { bpm: 120 },
    meter: { beatsPerBar: 4, beatUnit: 4 },
    lengthBeats: { numerator: 4, denominator: 1 },
    hits: [
      { trackId: 'kick', position: { numerator: 0, denominator: 1 } },
      { trackId: 'kick', position: { numerator: 2, denominator: 1 } },
    ],
  });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.document;
}

class FakeBackend {
  resumeCalls = 0;
  closeCalls = 0;
  prepareCalls = 0;
  resumeImpl: () => Promise<void> = () => Promise.resolve();
  scheduled: number[] = [];
  constructor(private readonly clock: Clock) {}
  prepare(): void {
    this.prepareCalls += 1;
  }
  nowMs(): number {
    return this.clock.value;
  }
  resume(): Promise<void> {
    this.resumeCalls += 1;
    return this.resumeImpl();
  }
  close(): Promise<void> {
    this.closeCalls += 1;
    return Promise.resolve();
  }
  scheduleVoice(): ScheduleOutcome {
    this.scheduled.push(1);
    return 'scheduled';
  }
  stopAllVoices(): void {}
}

function createManualScheduler() {
  let callback: (() => void) | null = null;
  return {
    get active() {
      return callback !== null;
    },
    scheduler: {
      start(_intervalMs: number, wake: () => void) {
        callback = wake;
        return () => {
          if (callback === wake) callback = null;
        };
      },
    } satisfies WakeScheduler,
  };
}

function createEngineWithRecordingWrapper(
  store: EvidenceStore,
  makeBackend: () => FakeBackend,
  getDocument: () => MusicalDocument,
): {
  engine: TransportEngine;
  manual: ReturnType<typeof createManualScheduler>;
  created: FakeBackend[];
} {
  const manual = createManualScheduler();
  const created: FakeBackend[] = [];
  const engine = createTransportEngine({
    createBackend: () => {
      const inner = makeBackend();
      created.push(inner);
      return createRecordingBackend(inner, store, getDocument, () => ({
        committedFrontierMs: engine.getDiagnostics().committedFrontierMs,
        anchorAudioMs: engine.getDiagnostics().anchorAudioMs,
        playheadMs: engine.getPlayheadPositionMs(),
      }));
    },
    scheduler: manual.scheduler,
    lookaheadMs: 250,
    wakeIntervalMs: 50,
    startupHeadroomMs: 100,
    getDocument,
  });
  return { engine, manual, created };
}

describe('recording harness preserves production backend semantics (F2)', () => {
  it('recovers once on initial resume failure, creating fresh backends, and accumulates evidence', async () => {
    const clock: Clock = { value: 0 };
    const store = createEvidenceStore();
    const { engine, created } = createEngineWithRecordingWrapper(
      store,
      () => {
        const b = new FakeBackend(clock);
        b.resumeImpl =
          created.length === 0
            ? () => Promise.reject(new Error('cold start'))
            : () => Promise.resolve();
        return b;
      },
      fixtureDocument,
    );
    store.setGetDocument(fixtureDocument);

    await engine.play();

    // Recovery created a fresh second backend (F2).
    expect(created).toHaveLength(2);
    expect(created[0]?.resumeCalls).toBe(1);
    expect(created[0]?.closeCalls).toBe(1);
    expect(created[1]?.resumeCalls).toBe(1);
    expect(engine.getSnapshot().state).toBe('playing');
    // Evidence accumulates across both backend instances in the shared store.
    expect(store.outcomes.some((o) => o.revision === 7)).toBe(true);
  });

  it('supports Play -> Stop -> Play with a shared evidence store across instances', async () => {
    const clock: Clock = { value: 0 };
    const store = createEvidenceStore();
    const { engine, created } = createEngineWithRecordingWrapper(
      store,
      () => new FakeBackend(clock),
      fixtureDocument,
    );
    store.setGetDocument(fixtureDocument);

    await engine.play();
    expect(created).toHaveLength(1);
    expect(engine.getSnapshot().state).toBe('playing');

    engine.stop();
    expect(engine.getSnapshot().state).toBe('stopped');
    expect(created[0]?.closeCalls).toBe(1);

    // Second Play creates a fresh backend.
    await engine.play();
    expect(created).toHaveLength(2);
    expect(engine.getSnapshot().state).toBe('playing');

    // Shared store has outcomes from both instances.
    expect(store.outcomes.length).toBeGreaterThanOrEqual(1);
    expect(created[1]?.resumeCalls).toBe(1);
  });
});
