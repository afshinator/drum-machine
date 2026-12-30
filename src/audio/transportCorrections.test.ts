import { type MusicalDocument, parseDocument } from '../music/document';
import type { PlannedEvent } from '../planner/planner';
import type { AudioBackend, LateEventReport, ScheduleOutcome, WakeScheduler } from './audioBackend';
import { createTransportEngine } from './transportEngine';

type Clock = { value: number };

function fixtureDocument(includeSnare = false): MusicalDocument {
  const hits = [
    { trackId: 'kick', position: { numerator: 0, denominator: 1 } },
    { trackId: 'kick', position: { numerator: 2, denominator: 1 } },
  ];
  if (includeSnare) {
    hits.push({ trackId: 'snare', position: { numerator: 0, denominator: 1 } });
  }
  const result = parseDocument({
    version: 1,
    revision: 7,
    tempo: { bpm: 120 },
    meter: { beatsPerBar: 4, beatUnit: 4 },
    lengthBeats: { numerator: 4, denominator: 1 },
    hits,
  });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.document;
}

class FakeBackend implements AudioBackend {
  readonly calls: string[] = [];
  readonly scheduled: Array<{ event: PlannedEvent; whenMs: number }> = [];
  prepareCalls = 0;
  resumeCalls = 0;
  closeCalls = 0;
  stopAllCalls = 0;
  resumeImpl: () => Promise<void> = () => Promise.resolve();
  closeImpl: () => Promise<void> = () => Promise.resolve();
  prepareImpl: () => void = () => {};
  scheduleImpl: (event: PlannedEvent, whenMs: number) => ScheduleOutcome | undefined = () =>
    undefined;

  constructor(private readonly clock: Clock) {}

  prepare(): void {
    this.prepareCalls += 1;
    this.calls.push('prepare');
    this.prepareImpl();
  }

  nowMs(): number {
    return this.clock.value;
  }

  resume(): Promise<void> {
    this.resumeCalls += 1;
    this.calls.push('resume');
    return this.resumeImpl();
  }

  close(): Promise<void> {
    this.closeCalls += 1;
    this.calls.push('close');
    return this.closeImpl();
  }

  scheduleVoice(event: PlannedEvent, whenMs: number): ScheduleOutcome {
    this.calls.push('schedule');
    const outcome = this.scheduleImpl(event, whenMs) ?? 'scheduled';
    if (outcome === 'skipped') return 'skipped';
    this.scheduled.push({ event, whenMs });
    return 'scheduled';
  }

  stopAllVoices(): void {
    this.stopAllCalls += 1;
    this.calls.push('stopAll');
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

function advanceClock(
  clock: Clock,
  scheduler: ReturnType<typeof createManualScheduler>,
  ms: number,
) {
  const steps = Math.max(1, Math.round(ms / 50));
  for (let step = 0; step < steps; step += 1) {
    clock.value += ms / steps;
    scheduler.tick();
  }
}

describe('T4 corrections', () => {
  it('T4R1: schedules first beat with startup headroom, prepares buffers before scheduling, and advances phase', async () => {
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
    expect(backend.calls.slice(0, 2)).toEqual(['resume', 'prepare']);
    expect(backend.scheduled.map((item) => [item.event.occurrenceId, item.whenMs])).toEqual([
      ['kick:0/1@cycle0', 100],
    ]);

    advanceClock(clock, manual, 50);
    expect(engine.getPlayheadPositionMs()).toBe(0);
    advanceClock(clock, manual, 50);
    expect(engine.getPlayheadPositionMs()).toBe(0);
    advanceClock(clock, manual, 50);
    expect(engine.getPlayheadPositionMs()).toBe(50);
  });

  it('T4R1: preserves musical phase across pause/resume with headroom on an advancing clock', async () => {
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
    advanceClock(clock, manual, 500);
    expect(engine.getPlayheadPositionMs()).toBe(400);
    engine.pause();
    expect(engine.getPlayheadPositionMs()).toBe(400);

    clock.value = 2000;
    await engine.resume();
    advanceClock(clock, manual, 700);
    expect(backend.scheduled).toContainEqual({
      event: expect.objectContaining({ occurrenceId: 'kick:2/1@cycle0' }),
      whenMs: 2700,
    });
  });

  it('T4R2: reports late events within planner limits and schedules the next future beat', async () => {
    const clock: Clock = { value: 0 };
    const backend = new FakeBackend(clock);
    const manual = createManualScheduler();
    const reports: LateEventReport[] = [];
    const engine = createTransportEngine({
      createBackend: () => backend,
      scheduler: manual.scheduler,
      lookaheadMs: 250,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => fixtureDocument(),
      onLateEvent: (report) => reports.push(report),
    });

    await engine.play();
    clock.value = 1200;
    manual.tick();
    expect(engine.getSnapshot()).toMatchObject({
      state: 'playing',
      error: null,
      lateSkippedCount: 1,
    });
    expect(reports).toEqual([
      {
        occurrenceIds: ['kick:2/1@cycle0'],
        missedCount: 1,
        expiredFromMs: 250,
        expiredToMs: 1100,
        truncated: false,
      },
    ]);
    clock.value = 1900;
    manual.tick();
    expect(backend.scheduled).toContainEqual({
      event: expect.objectContaining({ occurrenceId: 'kick:0/1@cycle1' }),
      whenMs: 2100,
    });
  });

  it('T4R2: handles long scheduler gaps without querying expired coverage beyond planner limits', async () => {
    const clock: Clock = { value: 0 };
    const backend = new FakeBackend(clock);
    const manual = createManualScheduler();
    const reports: LateEventReport[] = [];
    const engine = createTransportEngine({
      createBackend: () => backend,
      scheduler: manual.scheduler,
      lookaheadMs: 250,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => fixtureDocument(),
      onLateEvent: (report) => reports.push(report),
    });

    await engine.play();
    clock.value = 600_100;
    expect(() => manual.tick()).not.toThrow();
    expect(engine.getSnapshot()).toMatchObject({
      state: 'playing',
      error: null,
      lateSkippedUnknown: true,
    });
    expect(reports).toEqual([
      {
        occurrenceIds: [],
        missedCount: null,
        expiredFromMs: 250,
        expiredToMs: 600_000,
        truncated: true,
      },
    ]);
    expect(backend.scheduled).toContainEqual({
      event: expect.objectContaining({ occurrenceId: 'kick:0/1@cycle300' }),
      whenMs: 600_100,
    });
  });

  it('T4R1/T4R2: accounts adapter-skipped simultaneous hits and reports them', async () => {
    const clock: Clock = { value: 0 };
    const backend = new FakeBackend(clock);
    backend.scheduleImpl = () => 'skipped';
    const manual = createManualScheduler();
    const reports: LateEventReport[] = [];
    const engine = createTransportEngine({
      createBackend: () => backend,
      scheduler: manual.scheduler,
      lookaheadMs: 250,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => fixtureDocument(true),
      onLateEvent: (report) => reports.push(report),
    });

    await engine.play();
    expect(engine.getSnapshot()).toMatchObject({
      state: 'playing',
      error: null,
      lateSkippedCount: 2,
      lateSkippedUnknown: false,
    });
    expect(backend.scheduled).toEqual([]);
    expect(reports).toEqual([
      {
        occurrenceIds: ['kick:0/1@cycle0', 'snare:0/1@cycle0'],
        missedCount: 2,
        expiredFromMs: 0,
        expiredToMs: 0,
        truncated: false,
      },
    ]);
  });

  it('T4R2: stops safely on future planner failure without repeated scheduling', async () => {
    const clock: Clock = { value: 0 };
    const backend = new FakeBackend(clock);
    const manual = createManualScheduler();
    const dense = parseDocument({
      version: 1,
      revision: 7,
      tempo: { bpm: 120 },
      meter: { beatsPerBar: 4, beatUnit: 4 },
      lengthBeats: { numerator: 4, denominator: 1 },
      hits: Array.from({ length: 100 }, (_, index) => ({
        trackId: 'kick',
        position: { numerator: index, denominator: 100 },
      })),
    });
    if (!dense.ok) throw new Error(JSON.stringify(dense.errors));
    const engine = createTransportEngine({
      createBackend: () => backend,
      scheduler: manual.scheduler,
      lookaheadMs: 60_000,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => dense.document,
    });

    await expect(engine.play()).resolves.toBeUndefined();
    expect(engine.getSnapshot()).toMatchObject({
      state: 'stopped',
      error: expect.stringContaining('event limit 1024'),
    });
    expect(manual.active).toBe(false);
    expect(backend.stopAllCalls).toBeGreaterThanOrEqual(1);
    manual.tick();
    expect(backend.scheduled).toEqual([]);
  });

  it('T4R2: handles adapter schedule failure without duplicates or misleading playing state', async () => {
    const clock: Clock = { value: 0 };
    const backend = new FakeBackend(clock);
    const manual = createManualScheduler();
    let attempts = 0;
    backend.scheduleImpl = () => {
      attempts += 1;
      if (attempts === 2) throw new Error('voice failed');
    };
    const engine = createTransportEngine({
      createBackend: () => backend,
      scheduler: manual.scheduler,
      lookaheadMs: 250,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => fixtureDocument(true),
    });

    await expect(engine.play()).resolves.toBeUndefined();
    expect(engine.getSnapshot()).toMatchObject({
      state: 'stopped',
      error: expect.stringContaining('voice failed'),
    });
    expect(attempts).toBe(2);
    expect(backend.stopAllCalls).toBe(1);
    expect(manual.active).toBe(false);
    manual.tick();
    expect(attempts).toBe(2);
  });

  it('T4R1/T4R2: catches prepare failure safely instead of playing or rejecting unhandled', async () => {
    const clock: Clock = { value: 0 };
    const backend = new FakeBackend(clock);
    const manual = createManualScheduler();
    backend.prepareImpl = () => {
      throw new Error('prepare failed');
    };
    const engine = createTransportEngine({
      createBackend: () => backend,
      scheduler: manual.scheduler,
      lookaheadMs: 250,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => fixtureDocument(),
    });

    await expect(engine.play()).resolves.toBeUndefined();
    expect(engine.getSnapshot()).toMatchObject({
      state: 'stopped',
      error: expect.stringContaining('prepare failed'),
    });
    expect(manual.active).toBe(false);
    expect(backend.scheduled).toEqual([]);
  });

  it('T4R3: Stop then Play during pending resume uses a fresh backend and closes the stale one', async () => {
    const clock: Clock = { value: 0 };
    const gate1 = deferred();
    const backend1 = new FakeBackend(clock);
    let backend1ResumeCalls = 0;
    backend1.resumeImpl = () => {
      backend1ResumeCalls += 1;
      return backend1ResumeCalls === 1 ? gate1.promise : Promise.resolve();
    };
    const backend2 = new FakeBackend(clock);
    const manual = createManualScheduler();
    const created: FakeBackend[] = [];
    const engine = createTransportEngine({
      createBackend: () => {
        const next = created.length === 0 ? backend1 : backend2;
        created.push(next);
        return next;
      },
      scheduler: manual.scheduler,
      lookaheadMs: 250,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => fixtureDocument(),
    });

    const playA = engine.play();
    engine.stop();
    await engine.play();
    expect(created).toHaveLength(2);
    expect(engine.getSnapshot().state).toBe('playing');
    expect(backend2.scheduled).toHaveLength(1);
    expect(backend1.scheduled).toEqual([]);

    gate1.resolve();
    await playA;
    expect(backend1.closeCalls).toBe(1);
    expect(backend2.closeCalls).toBe(0);
    expect(engine.getSnapshot().state).toBe('playing');
    expect(backend2.scheduled).toHaveLength(1);
  });

  it('T4R3: handles close-in-flight with Stop then Play without adopting a closing backend', async () => {
    const clock: Clock = { value: 0 };
    const closeGate = deferred();
    const backend1 = new FakeBackend(clock);
    let resumeCalls = 0;
    backend1.resumeImpl = () => {
      resumeCalls += 1;
      return resumeCalls === 1 ? Promise.reject(new Error('cold start')) : Promise.resolve();
    };
    backend1.closeImpl = () => closeGate.promise;
    const backend2 = new FakeBackend(clock);
    const manual = createManualScheduler();
    const created: FakeBackend[] = [];
    const engine = createTransportEngine({
      createBackend: () => {
        const next = created.length === 0 ? backend1 : backend2;
        created.push(next);
        return next;
      },
      scheduler: manual.scheduler,
      lookaheadMs: 250,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => fixtureDocument(),
    });

    const playA = engine.play();
    await new Promise((resolve) => setTimeout(resolve, 0));
    engine.stop();
    await engine.play();
    expect(created).toHaveLength(2);
    expect(engine.getSnapshot().state).toBe('playing');
    expect(backend2.scheduled).toHaveLength(1);
    expect(backend1.scheduled).toEqual([]);

    closeGate.resolve();
    await playA;
    expect(created).toHaveLength(2);
    expect(backend1.closeCalls).toBe(1);
    expect(backend2.closeCalls).toBe(0);
    expect(engine.getSnapshot().state).toBe('playing');
  });

  it('T4R3: reports recreation factory failure without unhandled rejection', async () => {
    const clock: Clock = { value: 0 };
    const backend1 = new FakeBackend(clock);
    backend1.resumeImpl = () => Promise.reject(new Error('cold start'));
    const manual = createManualScheduler();
    let factoryCalls = 0;
    const engine = createTransportEngine({
      createBackend: () => {
        factoryCalls += 1;
        if (factoryCalls === 1) return backend1;
        throw new Error('recreate failed');
      },
      scheduler: manual.scheduler,
      lookaheadMs: 250,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => fixtureDocument(),
    });

    await expect(engine.play()).resolves.toBeUndefined();
    expect(factoryCalls).toBe(2);
    expect(engine.getSnapshot()).toMatchObject({
      state: 'stopped',
      error: expect.stringContaining('recreate failed'),
    });
    expect(backend1.scheduled).toEqual([]);
  });

  it('T4R3: disposal during recovery closes only the owned pending backend', async () => {
    const clock: Clock = { value: 0 };
    const closeGate = deferred();
    const backend1 = new FakeBackend(clock);
    backend1.resumeImpl = () => Promise.reject(new Error('cold start'));
    backend1.closeImpl = () => closeGate.promise;
    const manual = createManualScheduler();
    let factoryCalls = 0;
    const engine = createTransportEngine({
      createBackend: () => {
        factoryCalls += 1;
        return backend1;
      },
      scheduler: manual.scheduler,
      lookaheadMs: 250,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => fixtureDocument(),
    });

    const playPromise = engine.play();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(backend1.closeCalls).toBe(1);
    engine.dispose();
    expect(backend1.closeCalls).toBe(1);
    closeGate.resolve();
    await playPromise;
    expect(factoryCalls).toBe(1);
    expect(backend1.closeCalls).toBe(1);
    expect(backend1.scheduled).toEqual([]);
    expect(engine.getSnapshot()).toMatchObject({ state: 'stopped', error: null });
  });

  it('T4R2: handles synchronous audio-clock failure during initial wake without misleading state', async () => {
    const clock: Clock = { value: 0 };
    const backend = new FakeBackend(clock);
    let nowCalls = 0;
    backend.nowMs = () => {
      nowCalls += 1;
      if (nowCalls === 2) throw new Error('clock unavailable');
      return clock.value;
    };
    const manual = createManualScheduler();
    const engine = createTransportEngine({
      createBackend: () => backend,
      scheduler: manual.scheduler,
      lookaheadMs: 250,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => fixtureDocument(),
    });

    await expect(engine.play()).resolves.toBeUndefined();
    expect(engine.getSnapshot()).toMatchObject({
      state: 'stopped',
      error: expect.stringContaining('clock unavailable'),
    });
    expect(manual.active).toBe(false);
    expect(backend.scheduled).toEqual([]);
    expect(backend.stopAllCalls).toBeGreaterThanOrEqual(1);
    expect(backend.closeCalls).toBeGreaterThanOrEqual(1);
  });

  it('T4R2: handles clock failure during a running wake without throwing from the scheduler callback', async () => {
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
    backend.nowMs = () => {
      throw new Error('clock lost');
    };
    expect(() => manual.tick()).not.toThrow();
    expect(engine.getSnapshot()).toMatchObject({
      state: 'stopped',
      error: expect.stringContaining('clock lost'),
    });
    expect(manual.active).toBe(false);
    expect(backend.stopAllCalls).toBeGreaterThanOrEqual(1);
  });

  it('T4R2: stops safely when scheduleVoice and stopAllVoices both throw during failure cleanup', async () => {
    const clock: Clock = { value: 0 };
    const backend = new FakeBackend(clock);
    backend.scheduleImpl = () => {
      throw new Error('voice schedule failed');
    };
    backend.stopAllVoices = () => {
      throw new Error('voice stop failed');
    };
    const manual = createManualScheduler();
    const engine = createTransportEngine({
      createBackend: () => backend,
      scheduler: manual.scheduler,
      lookaheadMs: 250,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => fixtureDocument(),
    });

    await expect(engine.play()).resolves.toBeUndefined();
    expect(engine.getSnapshot()).toMatchObject({
      state: 'stopped',
      error: expect.stringContaining('voice schedule failed'),
    });
    expect(manual.active).toBe(false);
    expect(backend.closeCalls).toBeGreaterThanOrEqual(1);
  });

  it('T4R3: stop and dispose do not throw when adapter voice cleanup throws', async () => {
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
    backend.stopAllVoices = () => {
      throw new Error('voice stop failed');
    };
    expect(() => engine.stop()).not.toThrow();
    expect(engine.getSnapshot()).toMatchObject({ state: 'stopped', error: null });
    expect(backend.closeCalls).toBeGreaterThanOrEqual(1);
    expect(() => engine.dispose()).not.toThrow();
    expect(engine.getSnapshot()).toMatchObject({ state: 'stopped', error: null });
  });

  it('T4R2: handles scheduler startup failure after initial voice scheduling', async () => {
    const clock: Clock = { value: 0 };
    const backend = new FakeBackend(clock);
    const engine = createTransportEngine({
      createBackend: () => backend,
      scheduler: {
        start() {
          throw new Error('scheduler start failed');
        },
      },
      lookaheadMs: 250,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => fixtureDocument(),
    });

    await expect(engine.play()).resolves.toBeUndefined();
    expect(engine.getSnapshot()).toMatchObject({
      state: 'stopped',
      error: expect.stringContaining('scheduler start failed'),
    });
    expect(backend.scheduled.length).toBeGreaterThan(0);
    expect(backend.stopAllCalls).toBeGreaterThanOrEqual(1);
    expect(backend.closeCalls).toBeGreaterThanOrEqual(1);
  });
});
