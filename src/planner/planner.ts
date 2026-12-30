import { type MusicalDocument, TRACK_ROSTER, type TrackId } from '../music/document';
import { compareRationals, type Rational } from '../music/rational';

export const MAX_PLAN_QUERY_MS = 60_000;
export const MAX_PLAN_EVENTS = 1_024;
export const MAX_PLAN_TIME_MS = Number.MAX_SAFE_INTEGER;

export type MusicalRange = {
  readonly startMs: number;
  readonly endMs: number;
};

export type PlannedEvent = {
  readonly occurrenceId: string;
  readonly trackId: TrackId;
  readonly position: Rational;
  readonly cycle: number;
  readonly onsetMs: number;
};

type ExactFraction = {
  readonly numerator: bigint;
  readonly denominator: bigint;
};

function exactMsFraction(value: number): ExactFraction {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value, false);
  const high = view.getUint32(0, false);
  const low = view.getUint32(4, false);
  const bits = (BigInt(high) << 32n) | BigInt(low);
  const sign = bits >> 63n === 1n ? -1n : 1n;
  const exponent = Number((bits >> 52n) & 0x7ffn);
  const mantissa = bits & ((1n << 52n) - 1n);
  if (exponent === 0) {
    if (mantissa === 0n) return { numerator: 0n, denominator: 1n };
    return { numerator: sign * mantissa, denominator: 1n << 1074n };
  }
  const significand = (1n << 52n) | mantissa;
  const power = exponent - 1075;
  if (power >= 0) {
    return { numerator: sign * significand * (1n << BigInt(power)), denominator: 1n };
  }
  return { numerator: sign * significand, denominator: 1n << BigInt(-power) };
}

function compareExactFractions(a: ExactFraction, b: ExactFraction): number {
  const left = a.numerator * b.denominator;
  const right = b.numerator * a.denominator;
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function trackOrder(trackId: TrackId): number {
  const index = TRACK_ROSTER.findIndex((track) => track.id === trackId);
  return index === -1 ? TRACK_ROSTER.length : index;
}

function compareEvents(a: PlannedEvent, b: PlannedEvent): number {
  if (a.cycle !== b.cycle) return a.cycle - b.cycle;
  const positionDifference = compareRationals(a.position, b.position);
  if (positionDifference !== 0) return positionDifference;
  const trackDifference = trackOrder(a.trackId) - trackOrder(b.trackId);
  if (trackDifference !== 0) return trackDifference;
  if (a.occurrenceId < b.occurrenceId) return -1;
  if (a.occurrenceId > b.occurrenceId) return 1;
  return 0;
}

function validateBound(value: number, name: 'startMs' | 'endMs'): void {
  if (!Number.isFinite(value) || Math.abs(value) > MAX_PLAN_TIME_MS) {
    throw new RangeError(
      `range ${name} must be finite and within ±${MAX_PLAN_TIME_MS} ms, received ${value}`,
    );
  }
}

export function planEvents(document: MusicalDocument, range: MusicalRange): PlannedEvent[] {
  validateBound(range.startMs, 'startMs');
  validateBound(range.endMs, 'endMs');
  if (range.endMs <= range.startMs) return [];

  const durationMs = range.endMs - range.startMs;
  if (durationMs > MAX_PLAN_QUERY_MS) {
    throw new RangeError(
      `range duration ${durationMs} ms exceeds planner limit ${MAX_PLAN_QUERY_MS} ms`,
    );
  }

  const beatMs = 60_000 / document.tempo.bpm;
  const loopMs = (document.lengthBeats.numerator * beatMs) / document.lengthBeats.denominator;
  const firstCycle = Math.max(0, Math.floor(range.startMs / loopMs));
  const events: PlannedEvent[] = [];
  const startBound = exactMsFraction(range.startMs);
  const endBound = exactMsFraction(range.endMs);
  const lengthNumerator = BigInt(document.lengthBeats.numerator);
  const lengthDenominator = BigInt(document.lengthBeats.denominator);
  const bpm = BigInt(document.tempo.bpm);

  for (let cycle = firstCycle; cycle * loopMs < range.endMs; cycle += 1) {
    const cycleStartMs = cycle * loopMs;
    for (const hit of document.hits) {
      const positionNumerator = BigInt(hit.position.numerator);
      const positionDenominator = BigInt(hit.position.denominator);
      // Exact onset ms = ((cycle * Ln * pd + pn * Ld) * 60000) / (Ld * pd * bpm).
      const onsetExact: ExactFraction = {
        numerator:
          (BigInt(cycle) * lengthNumerator * positionDenominator +
            positionNumerator * lengthDenominator) *
          60_000n,
        denominator: lengthDenominator * positionDenominator * bpm,
      };
      const insideRange =
        compareExactFractions(onsetExact, startBound) >= 0 &&
        compareExactFractions(onsetExact, endBound) < 0;
      if (!insideRange) continue;
      if (events.length >= MAX_PLAN_EVENTS) {
        throw new RangeError(`query would exceed planner event limit ${MAX_PLAN_EVENTS} events`);
      }
      const onsetMs = cycleStartMs + (hit.position.numerator * beatMs) / hit.position.denominator;
      events.push({
        occurrenceId: `${hit.trackId}:${hit.position.numerator}/${hit.position.denominator}@cycle${cycle}`,
        trackId: hit.trackId,
        position: hit.position,
        cycle,
        onsetMs,
      });
    }
  }

  events.sort(compareEvents);
  return events;
}
