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

function trackOrder(trackId: TrackId): number {
  const index = TRACK_ROSTER.findIndex((track) => track.id === trackId);
  return index === -1 ? TRACK_ROSTER.length : index;
}

function compareEvents(a: PlannedEvent, b: PlannedEvent): number {
  if (a.onsetMs !== b.onsetMs) return a.onsetMs - b.onsetMs;
  const trackDifference = trackOrder(a.trackId) - trackOrder(b.trackId);
  if (trackDifference !== 0) return trackDifference;
  const positionDifference = compareRationals(a.position, b.position);
  if (positionDifference !== 0) return positionDifference;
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

  for (let cycle = firstCycle; cycle * loopMs < range.endMs; cycle += 1) {
    const cycleStartMs = cycle * loopMs;
    for (const hit of document.hits) {
      const onsetMs = cycleStartMs + (hit.position.numerator * beatMs) / hit.position.denominator;
      if (onsetMs >= range.startMs && onsetMs < range.endMs) {
        if (events.length >= MAX_PLAN_EVENTS) {
          throw new RangeError(`query would exceed planner event limit ${MAX_PLAN_EVENTS} events`);
        }
        events.push({
          occurrenceId: `${hit.trackId}:${hit.position.numerator}/${hit.position.denominator}@cycle${cycle}`,
          trackId: hit.trackId,
          position: hit.position,
          cycle,
          onsetMs,
        });
      }
    }
  }

  events.sort(compareEvents);
  return events;
}
