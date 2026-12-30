import { type MusicalDocument, parseDocument } from '../music/document';
import { MAX_PLAN_QUERY_MS, type MusicalRange, type PlannedEvent, planEvents } from './planner';

type RawHit = {
  trackId: string;
  position: { numerator: number; denominator: number };
};

function parseFixture(hits: readonly RawHit[], revision = 0): MusicalDocument {
  const result = parseDocument({
    version: 1,
    revision,
    tempo: { bpm: 120 },
    meter: { beatsPerBar: 4, beatUnit: 4 },
    lengthBeats: { numerator: 4, denominator: 1 },
    hits,
  });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.document;
}

function fixedFixture(): MusicalDocument {
  return parseFixture(
    [
      { trackId: 'kick', position: { numerator: 0, denominator: 1 } },
      { trackId: 'kick', position: { numerator: 2, denominator: 1 } },
    ],
    5,
  );
}

const expectedGolden: readonly PlannedEvent[] = [
  {
    occurrenceId: 'kick:0/1@cycle0',
    trackId: 'kick',
    position: { numerator: 0, denominator: 1 },
    cycle: 0,
    onsetMs: 0,
  },
  {
    occurrenceId: 'kick:2/1@cycle0',
    trackId: 'kick',
    position: { numerator: 2, denominator: 1 },
    cycle: 0,
    onsetMs: 1000,
  },
  {
    occurrenceId: 'kick:0/1@cycle1',
    trackId: 'kick',
    position: { numerator: 0, denominator: 1 },
    cycle: 1,
    onsetMs: 2000,
  },
  {
    occurrenceId: 'kick:2/1@cycle1',
    trackId: 'kick',
    position: { numerator: 2, denominator: 1 },
    cycle: 1,
    onsetMs: 3000,
  },
  {
    occurrenceId: 'kick:0/1@cycle2',
    trackId: 'kick',
    position: { numerator: 0, denominator: 1 },
    cycle: 2,
    onsetMs: 4000,
  },
  {
    occurrenceId: 'kick:2/1@cycle2',
    trackId: 'kick',
    position: { numerator: 2, denominator: 1 },
    cycle: 2,
    onsetMs: 5000,
  },
];

const expectedLoopWrap: readonly PlannedEvent[] = expectedGolden.slice(1, 5);

type Planner = (document: MusicalDocument, range: MusicalRange) => PlannedEvent[];

function expectPlannedEvents(
  planner: Planner,
  document: MusicalDocument,
  range: MusicalRange,
  expected: readonly PlannedEvent[],
): void {
  const events = planner(document, range);
  expect(events).toEqual(expected);
  const ids = events.map((event) => event.occurrenceId);
  expect(new Set(ids).size).toBe(ids.length);
  const onsets = events.map((event) => event.onsetMs);
  expect(onsets).toEqual([...onsets].sort((a, b) => a - b));
}

describe('deterministic nominal event planner', () => {
  it('plans the hand-derived golden event list for the fixed fixture', () => {
    const document = fixedFixture();
    expectPlannedEvents(planEvents, document, { startMs: 0, endMs: 6000 }, expectedGolden);
    expect(document.revision).toBe(5);
  });

  it('orders loop-wrap events across cycles', () => {
    expectPlannedEvents(
      planEvents,
      fixedFixture(),
      { startMs: 1000, endMs: 5000 },
      expectedLoopWrap,
    );
  });

  it('pins half-open range boundaries at both edges', () => {
    const document = fixedFixture();
    expectPlannedEvents(
      planEvents,
      document,
      { startMs: 0, endMs: 1000 },
      expectedGolden.slice(0, 1),
    );
    expectPlannedEvents(
      planEvents,
      document,
      { startMs: 1000, endMs: 2000 },
      expectedGolden.slice(1, 2),
    );
    expectPlannedEvents(planEvents, document, { startMs: 0, endMs: 0 }, []);
    expectPlannedEvents(planEvents, document, { startMs: 2000, endMs: 1000 }, []);
  });

  it('keeps exact rational positions and schedules non-integer hits without quantization', () => {
    const document = parseFixture([
      { trackId: 'kick', position: { numerator: 0, denominator: 1 } },
      { trackId: 'snare', position: { numerator: 1, denominator: 3 } },
    ]);
    const onsetMs = 500 / 3;
    expectPlannedEvents(planEvents, document, { startMs: 0, endMs: onsetMs }, [
      {
        occurrenceId: 'kick:0/1@cycle0',
        trackId: 'kick',
        position: { numerator: 0, denominator: 1 },
        cycle: 0,
        onsetMs: 0,
      },
    ]);
    expectPlannedEvents(planEvents, document, { startMs: onsetMs, endMs: 1000 }, [
      {
        occurrenceId: 'snare:1/3@cycle0',
        trackId: 'snare',
        position: { numerator: 1, denominator: 3 },
        cycle: 0,
        onsetMs,
      },
    ]);
  });

  it('keeps occurrence identity stable across overlapping queries and per-result uniqueness', () => {
    const document = fixedFixture();
    const snapshot = JSON.parse(JSON.stringify(document));

    const firstA = planEvents(document, { startMs: 0, endMs: 2500 });
    const resultB = planEvents(document, { startMs: 1900, endMs: 3500 });
    const secondA = planEvents(document, { startMs: 0, endMs: 2500 });

    expect(firstA).toEqual(expectedGolden.slice(0, 3));
    expect(resultB).toEqual(expectedGolden.slice(2, 4));
    expect(secondA).toEqual(firstA);
    expect(document).toEqual(snapshot);

    const shared = resultB.find((event) => event.occurrenceId === 'kick:0/1@cycle1');
    expect(shared).toEqual(expectedGolden[2]);
    expect(firstA).toContainEqual(shared);
    expect(new Set(firstA.map((event) => event.occurrenceId)).size).toBe(firstA.length);
    expect(new Set(resultB.map((event) => event.occurrenceId)).size).toBe(resultB.length);
  });

  it('orders simultaneous hits deterministically by roster order', () => {
    const document = parseFixture([
      { trackId: 'snare', position: { numerator: 0, denominator: 1 } },
      { trackId: 'kick', position: { numerator: 0, denominator: 1 } },
    ]);
    expectPlannedEvents(planEvents, document, { startMs: 0, endMs: 500 }, [
      {
        occurrenceId: 'kick:0/1@cycle0',
        trackId: 'kick',
        position: { numerator: 0, denominator: 1 },
        cycle: 0,
        onsetMs: 0,
      },
      {
        occurrenceId: 'snare:0/1@cycle0',
        trackId: 'snare',
        position: { numerator: 0, denominator: 1 },
        cycle: 0,
        onsetMs: 0,
      },
    ]);
  });

  it('rejects ranges beyond the duration limit instead of iterating unbounded', () => {
    const atLimit = planEvents(fixedFixture(), { startMs: 0, endMs: MAX_PLAN_QUERY_MS });
    expect(atLimit).toHaveLength(60);
    expect(atLimit[0]?.onsetMs).toBe(0);
    expect(atLimit[atLimit.length - 1]?.onsetMs).toBe(59_000);
    expect(atLimit[atLimit.length - 1]?.occurrenceId).toBe('kick:2/1@cycle29');

    expect(() => planEvents(fixedFixture(), { startMs: 0, endMs: MAX_PLAN_QUERY_MS + 1 })).toThrow(
      /exceeds planner limit 60000 ms/,
    );
    expect(() =>
      planEvents(fixedFixture(), { startMs: 0, endMs: Number.MAX_SAFE_INTEGER }),
    ).toThrow(/exceeds planner limit 60000 ms/);
  });

  it('rejects a query that would exceed the planner event limit', () => {
    const manyHits = Array.from({ length: 100 }, (_, index) => ({
      trackId: 'kick',
      position: { numerator: index, denominator: 100 },
    }));
    const document = parseFixture(manyHits);

    const accepted = planEvents(document, { startMs: 0, endMs: 20_000 });
    expect(accepted).toHaveLength(1000);
    expect(new Set(accepted.map((event) => event.occurrenceId)).size).toBe(accepted.length);

    expect(() => planEvents(document, { startMs: 0, endMs: 22_000 })).toThrow(
      /event limit 1024 events/,
    );
  });

  it('rejects non-finite and out-of-safe-integer range bounds', () => {
    const document = fixedFixture();
    expect(() => planEvents(document, { startMs: Number.NaN, endMs: 1000 })).toThrow(
      /range startMs must be finite/,
    );
    expect(() => planEvents(document, { startMs: 0, endMs: Number.POSITIVE_INFINITY })).toThrow(
      /range endMs must be finite/,
    );
    expect(() => planEvents(document, { startMs: 1e20, endMs: 1.0000000000000002e20 })).toThrow(
      /within ±9007199254740991 ms/,
    );
  });

  it('orders close exact positions by musical position before simultaneous tie-breaking', () => {
    // B = 67108863; 22369621/B = 1/3 and 22369622/B = 1/3 + 1/B.
    const document = parseFixture([
      { trackId: 'snare', position: { numerator: 22369621, denominator: 67108863 } },
      { trackId: 'kick', position: { numerator: 22369622, denominator: 67108863 } },
    ]);
    const cycle = 500_000_000;
    const startMs = cycle * 2000;
    const events = planEvents(document, { startMs, endMs: startMs + 500 });

    expect(events.map((event) => event.occurrenceId)).toEqual([
      `snare:1/3@cycle${cycle}`,
      `kick:22369622/67108863@cycle${cycle}`,
    ]);
    expect(events[0]?.onsetMs).toBe(events[1]?.onsetMs);
    expect(events[0]?.position).toEqual({ numerator: 1, denominator: 3 });
    expect(events[1]?.position).toEqual({ numerator: 22369622, denominator: 67108863 });
  });

  it('compares range boundaries against exact onset fractions instead of rounded onsetMs', () => {
    // 500/7 rounds up in IEEE-754 (71.42857142857143 > exact 500/7), so exact onset 500/7 is
    // inside [0, 500/7) and outside [500/7, 1000).
    const seventhBeat = parseFixture([
      { trackId: 'snare', position: { numerator: 1, denominator: 7 } },
    ]);
    const boundaryMs = 500 / 7;
    expect(
      planEvents(seventhBeat, { startMs: 0, endMs: boundaryMs }).map((event) => event.occurrenceId),
    ).toEqual(['snare:1/7@cycle0']);
    expect(planEvents(seventhBeat, { startMs: boundaryMs, endMs: 1000 })).toEqual([]);

    // At cycle 500_000_000 the exact onset is start + 1000 - 500/10000001, below end,
    // while the numeric onsetMs rounds to end.
    const cycle = 500_000_000;
    const startMs = cycle * 2000;
    const nearEnd = parseFixture([
      { trackId: 'kick', position: { numerator: 20000001, denominator: 10000001 } },
    ]);
    const events = planEvents(nearEnd, { startMs, endMs: startMs + 1000 });
    expect(events.map((event) => event.occurrenceId)).toEqual([
      `kick:20000001/10000001@cycle${cycle}`,
    ]);
    expect(Math.abs((events[0]?.onsetMs ?? 0) - (startMs + 1000))).toBeLessThan(0.001);
  });

  it('deliberate fault: dropping loop-wrap events trips the golden planner invariant', () => {
    const faultyPlanner: Planner = (document, range) =>
      planEvents(document, range).filter((event) => event.cycle === 0);
    expect(() =>
      expectPlannedEvents(
        faultyPlanner,
        fixedFixture(),
        { startMs: 1000, endMs: 5000 },
        expectedLoopWrap,
      ),
    ).toThrow();
  });
});
