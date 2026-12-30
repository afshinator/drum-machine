import { type MusicalDocument, parseDocument } from '../music/document';
import type { PlannedEvent } from '../planner/planner';
import type { AudioBackend, ScheduleOutcome, WakeScheduler } from './audioBackend';
import { createTransportEngine } from './transportEngine';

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

class FakeBackend implements AudioBackend {
  readonly scheduled: Array<{ event: PlannedEvent; whenMs: number }> = [];
  prepareCalls = 0;
  resumeCalls = 0;
  closeCalls = 0;
  stopAllCalls = 0;
  resumeImpl: () => Promise<void> = () => Promise.resolve();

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

  scheduleVoice(event: PlannedEvent, whenMs: number): ScheduleOutcome {
    this.scheduled.push({ event, whenMs });
    return 'scheduled';
  }

  stopAllVoices(): void {
    this.stopAllCalls += 1;
  }
}

function createManualScheduler() {
  let callback: (() => void) | null = null;
  const intervals: number[] = [];
  let stopCalls = 0;
  return {
    intervals,
    get stopCalls() {
      return stopCalls;
    },
    get active() {
      return callback !== null;
    },
    scheduler: {
      start(intervalMs: number, wake: () => void) {
        intervals.push(intervalMs);
        callback = wake;
        return () => {
          stopCalls += 1;
          if (callback === wake) callback = null;
        };
      },
    } satisfies WakeScheduler,
    tick() {
      callback?.();
    },
  };
}

function deferred() {
  let resolve: () => void = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<void>((resolvePromise, rejectPromise) => {
    resolve = () => resolvePromise();
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

describe('transport engine', () => {
  it('plays, pauses preserving musical position, resumes from it and stops clearing voices', async () => {
    const clock: Clock = { value: 0 };
    const backend = new FakeBackend(clock);
    const manual = createManualScheduler();
    const document = fixtureDocument();
    const engine = createTransportEngine({
      createBackend: () => backend,
      scheduler: manual.scheduler,
      lookaheadMs: 250,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => document,
    });

    await engine.play();
    expect(engine.getSnapshot()).toEqual({
      state: 'playing',
      error: null,
      lateSkippedCount: 0,
      lateSkippedUnknown: false,
    });
    expect(manual.intervals).toEqual([50]);
    expect(backend.scheduled.map((item) => [item.event.occurrenceId, item.whenMs])).toEqual([
      ['kick:0/1@cycle0', 100],
    ]);

    clock.value = 500;
    manual.tick();
    clock.value = 700;
    engine.pause();
    expect(engine.getSnapshot()).toEqual({
      state: 'paused',
      error: null,
      lateSkippedCount: 0,
      lateSkippedUnknown: false,
    });
    expect(engine.getPlayheadPositionMs()).toBe(600);
    expect(backend.stopAllCalls).toBe(1);
    expect(manual.active).toBe(false);

    clock.value = 2000;
    expect(engine.getPlayheadPositionMs()).toBe(600);
    await engine.resume();
    expect(engine.getSnapshot()).toEqual({
      state: 'playing',
      error: null,
      lateSkippedCount: 0,
      lateSkippedUnknown: false,
    });
    expect(manual.active).toBe(true);

    clock.value = 2300;
    manual.tick();
    expect(backend.scheduled).toContainEqual({
      event: expect.objectContaining({ occurrenceId: 'kick:2/1@cycle0', onsetMs: 1000 }),
      whenMs: 2500,
    });
    expect(
      backend.scheduled.filter((item) => item.event.occurrenceId === 'kick:0/1@cycle0'),
    ).toHaveLength(1);

    clock.value = 2500;
    engine.stop();
    expect(engine.getSnapshot()).toEqual({
      state: 'stopped',
      error: null,
      lateSkippedCount: 0,
      lateSkippedUnknown: false,
    });
    expect(engine.getPlayheadPositionMs()).toBe(0);
    expect(backend.stopAllCalls).toBe(2);
    expect(manual.active).toBe(false);
    expect(document.revision).toBe(7);
  });

  it('skips late foreground onsets instead of bunching them and reports them', async () => {
    const clock: Clock = { value: 0 };
    const backend = new FakeBackend(clock);
    const manual = createManualScheduler();
    const engine = createTransportEngine({
      createBackend: () => backend,
      scheduler: manual.scheduler,
      lookaheadMs: 250,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => fixtureDocument(),
    });

    await engine.play();
    expect(backend.scheduled.map((item) => item.whenMs)).toEqual([100]);

    clock.value = 1200;
    manual.tick();
    expect(backend.scheduled.map((item) => item.whenMs)).toEqual([100]);
    expect(engine.getSnapshot().lateSkippedCount).toBe(1);

    clock.value = 1900;
    manual.tick();
    expect(backend.scheduled.map((item) => [item.event.occurrenceId, item.whenMs])).toEqual([
      ['kick:0/1@cycle0', 100],
      ['kick:0/1@cycle1', 2100],
    ]);
  });

  it('recovers once when the first AudioContext resume fails', async () => {
    const clock: Clock = { value: 0 };
    const created: FakeBackend[] = [];
    const manual = createManualScheduler();
    const document = fixtureDocument();
    const engine = createTransportEngine({
      createBackend: () => {
        const backend = new FakeBackend(clock);
        backend.resumeImpl =
          created.length === 0
            ? () => Promise.reject(new Error('cold start'))
            : () => Promise.resolve();
        created.push(backend);
        return backend;
      },
      scheduler: manual.scheduler,
      lookaheadMs: 250,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => document,
    });

    await engine.play();
    expect(created).toHaveLength(2);
    const [first, second] = created;
    expect(first?.resumeCalls).toBe(1);
    expect(first?.closeCalls).toBe(1);
    expect(second?.resumeCalls).toBe(1);
    expect(second?.prepareCalls).toBe(1);
    expect(engine.getSnapshot()).toEqual({
      state: 'playing',
      error: null,
      lateSkippedCount: 0,
      lateSkippedUnknown: false,
    });
    expect(second?.scheduled).toHaveLength(1);
    expect(document.revision).toBe(7);
  });

  it('reports failure only after the second resume failure', async () => {
    const clock: Clock = { value: 0 };
    const created: FakeBackend[] = [];
    const manual = createManualScheduler();
    const engine = createTransportEngine({
      createBackend: () => {
        const backend = new FakeBackend(clock);
        backend.resumeImpl =
          created.length === 0
            ? () => Promise.reject(new Error('cold start'))
            : () => Promise.reject(new Error('still closed'));
        created.push(backend);
        return backend;
      },
      scheduler: manual.scheduler,
      lookaheadMs: 250,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => fixtureDocument(),
    });

    await engine.play();
    expect(created).toHaveLength(2);
    expect(created[0]?.closeCalls).toBe(1);
    expect(created[1]?.closeCalls).toBe(1);
    expect(engine.getSnapshot()).toEqual({
      state: 'stopped',
      error: 'Audio unavailable: still closed',
      lateSkippedCount: 0,
      lateSkippedUnknown: false,
    });
    expect(created[1]?.scheduled).toEqual([]);
    expect(manual.intervals).toEqual([]);
    expect(manual.active).toBe(false);
  });

  it('ignores stale async success after stop and does not restart playback', async () => {
    const clock: Clock = { value: 0 };
    const resumeGate = deferred();
    const backend = new FakeBackend(clock);
    backend.resumeImpl = () => resumeGate.promise;
    const manual = createManualScheduler();
    const document = fixtureDocument();
    let createdCount = 0;
    const engine = createTransportEngine({
      createBackend: () => {
        createdCount += 1;
        return backend;
      },
      scheduler: manual.scheduler,
      lookaheadMs: 250,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => document,
    });

    const playPromise = engine.play();
    expect(engine.getSnapshot().state).toBe('starting');
    engine.stop();
    expect(engine.getSnapshot()).toEqual({
      state: 'stopped',
      error: null,
      lateSkippedCount: 0,
      lateSkippedUnknown: false,
    });
    resumeGate.resolve();
    await playPromise;

    expect(engine.getSnapshot()).toEqual({
      state: 'stopped',
      error: null,
      lateSkippedCount: 0,
      lateSkippedUnknown: false,
    });
    expect(backend.scheduled).toEqual([]);
    expect(manual.active).toBe(false);
    expect(manual.intervals).toEqual([]);
    expect(createdCount).toBe(1);
    expect(document.revision).toBe(7);
  });

  it('ignores stale async rejection after stop without recovery or error', async () => {
    const clock: Clock = { value: 0 };
    const resumeGate = deferred();
    const backend = new FakeBackend(clock);
    backend.resumeImpl = () => resumeGate.promise;
    const manual = createManualScheduler();
    let createdCount = 0;
    const engine = createTransportEngine({
      createBackend: () => {
        createdCount += 1;
        return backend;
      },
      scheduler: manual.scheduler,
      lookaheadMs: 250,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => fixtureDocument(),
    });

    const playPromise = engine.play();
    engine.stop();
    resumeGate.reject(new Error('late rejection'));
    await playPromise;

    expect(engine.getSnapshot()).toEqual({
      state: 'stopped',
      error: null,
      lateSkippedCount: 0,
      lateSkippedUnknown: false,
    });
    expect(createdCount).toBe(1);
    expect(backend.closeCalls).toBe(1);
    expect(manual.active).toBe(false);
  });
});
