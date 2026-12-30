import { type MusicalDocument, parseDocument } from '../music/document';
import { applyCommand, createEditorState, type EditorState } from '../music/editor';
import { makeRational } from '../music/rational';
import type { PlannedEvent } from '../planner/planner';
import type { AudioBackend, ScheduleOutcome, WakeScheduler } from './audioBackend';
import { createTransportEngine } from './transportEngine';

type Clock = { value: number };

type ScheduledRecord = {
  occurrenceId: string;
  onsetMs: number;
  whenMs: number;
  scheduledAtMs: number;
};

function fixtureDocument(): MusicalDocument {
  const result = parseDocument({
    version: 1,
    revision: 3,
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

class RecordingBackend implements AudioBackend {
  readonly scheduled: ScheduledRecord[] = [];
  closeCalls = 0;

  constructor(private readonly clock: Clock) {}

  prepare(): void {}

  nowMs(): number {
    return this.clock.value;
  }

  resume(): Promise<void> {
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.closeCalls += 1;
    return Promise.resolve();
  }

  scheduleVoice(event: PlannedEvent, whenMs: number): ScheduleOutcome {
    this.scheduled.push({
      occurrenceId: event.occurrenceId,
      onsetMs: event.onsetMs,
      whenMs,
      scheduledAtMs: this.clock.value,
    });
    return 'scheduled';
  }

  stopAllVoices(): void {}
}

function createManualScheduler() {
  let callback: (() => void) | null = null;
  let starts = 0;
  return {
    get starts() {
      return starts;
    },
    get active() {
      return callback !== null;
    },
    scheduler: {
      start(_intervalMs: number, wake: () => void) {
        starts += 1;
        callback = wake;
        return () => {
          if (callback === wake) callback = null;
        };
      },
    } satisfies WakeScheduler,
    tick() {
      callback?.();
    },
  };
}

function addSnare(
  document: MusicalDocument,
  position: ReturnType<typeof makeRational>,
): EditorState {
  const result = applyCommand(createEditorState(document), {
    type: 'toggleHit',
    trackId: 'snare',
    position,
  });
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

function createTickDriver(clock: Clock, scheduler: ReturnType<typeof createManualScheduler>) {
  let nextWakeMs = -50;
  return (targetMs: number) => {
    while (nextWakeMs <= targetMs) {
      clock.value = nextWakeMs;
      scheduler.tick();
      nextWakeMs += 50;
    }
    clock.value = targetMs;
  };
}

describe('T5 live hit edit committed-horizon policy', () => {
  it('Fixture A: schedules a hit added beyond the committed frontier at its exact onset without restart', async () => {
    const clock: Clock = { value: -100 };
    const backend = new RecordingBackend(clock);
    const manual = createManualScheduler();
    let document = fixtureDocument();
    const engine = createTransportEngine({
      createBackend: () => backend,
      scheduler: manual.scheduler,
      lookaheadMs: 250,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => document,
    });
    const tickTo = createTickDriver(clock, manual);

    await engine.play();
    tickTo(600);
    document = addSnare(document, makeRational(2, 1)).document;

    tickTo(750);
    expect(backend.scheduled.map((record) => record.occurrenceId)).toEqual(['kick:0/1@cycle0']);

    tickTo(800);
    expect(backend.scheduled).toEqual([
      { occurrenceId: 'kick:0/1@cycle0', onsetMs: 0, whenMs: 0, scheduledAtMs: -100 },
      {
        occurrenceId: 'kick:2/1@cycle0',
        onsetMs: 1000,
        whenMs: 1000,
        scheduledAtMs: 800,
      },
      {
        occurrenceId: 'snare:2/1@cycle0',
        onsetMs: 1000,
        whenMs: 1000,
        scheduledAtMs: 800,
      },
    ]);
    const ids = backend.scheduled.map((record) => record.occurrenceId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(engine.getSnapshot()).toMatchObject({ state: 'playing', error: null });
    expect(manual.starts).toBe(1);
    expect(manual.active).toBe(true);
    expect(backend.closeCalls).toBe(0);
  });

  it('Fixture B: defers an edit inside committed coverage to its next occurrence outside the frontier', async () => {
    const clock: Clock = { value: -100 };
    const backend = new RecordingBackend(clock);
    const manual = createManualScheduler();
    let document = fixtureDocument();
    const engine = createTransportEngine({
      createBackend: () => backend,
      scheduler: manual.scheduler,
      lookaheadMs: 600,
      wakeIntervalMs: 50,
      startupHeadroomMs: 100,
      getDocument: () => document,
    });
    const tickTo = createTickDriver(clock, manual);

    await engine.play();
    tickTo(300);
    expect(engine.getPlayheadPositionMs()).toBe(300);
    clock.value = 320;
    document = addSnare(document, makeRational(1, 1)).document;

    tickTo(3000);
    expect(backend.scheduled).toEqual([
      { occurrenceId: 'kick:0/1@cycle0', onsetMs: 0, whenMs: 0, scheduledAtMs: -100 },
      {
        occurrenceId: 'kick:2/1@cycle0',
        onsetMs: 1000,
        whenMs: 1000,
        scheduledAtMs: 450,
      },
      {
        occurrenceId: 'kick:0/1@cycle1',
        onsetMs: 2000,
        whenMs: 2000,
        scheduledAtMs: 1450,
      },
      {
        occurrenceId: 'snare:1/1@cycle1',
        onsetMs: 2500,
        whenMs: 2500,
        scheduledAtMs: 1950,
      },
      {
        occurrenceId: 'kick:2/1@cycle1',
        onsetMs: 3000,
        whenMs: 3000,
        scheduledAtMs: 2450,
      },
    ]);
    expect(backend.scheduled.some((record) => record.occurrenceId === 'snare:1/1@cycle0')).toBe(
      false,
    );
    const ids = backend.scheduled.map((record) => record.occurrenceId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(engine.getSnapshot()).toMatchObject({
      state: 'playing',
      error: null,
      lateSkippedCount: 0,
      lateSkippedUnknown: false,
    });
    expect(manual.starts).toBe(1);
    expect(manual.active).toBe(true);
    expect(backend.closeCalls).toBe(0);
  });
});
