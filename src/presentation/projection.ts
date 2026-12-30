import { type MusicalDocument, TRACK_ROSTER, type TrackId } from '../music/document';
import { compareRationals, makeRational, type Rational, rationalEquals } from '../music/rational';

export type ProjectedBeat = {
  readonly index: number;
  readonly position: Rational;
};

export type ProjectedCell = {
  readonly beatIndex: number;
  readonly position: Rational;
  readonly active: boolean;
};

export type ProjectedTrack = {
  readonly trackId: TrackId;
  readonly name: string;
  readonly cells: readonly ProjectedCell[];
};

export type ProjectedHit = {
  readonly trackId: TrackId;
  readonly position: Rational;
};

export type GridProjection = {
  readonly revision: number;
  readonly tempoBpm: number;
  readonly meter: { readonly beatsPerBar: number; readonly beatUnit: number };
  readonly lengthBeats: Rational;
  readonly beats: readonly ProjectedBeat[];
  readonly tracks: readonly ProjectedTrack[];
  readonly offGridHits: readonly ProjectedHit[];
};

export type PlayheadProjection = {
  readonly beat: Rational;
  readonly barProgress: number;
};

const PLAYHEAD_BEAT_SCALE = 1_000_000;

function buildBeats(lengthBeats: Rational): ProjectedBeat[] {
  const beats: ProjectedBeat[] = [];
  for (let index = 0; ; index += 1) {
    const position = makeRational(index, 1);
    if (compareRationals(position, lengthBeats) >= 0) break;
    beats.push({ index, position });
  }
  return beats;
}

export function projectGrid(document: MusicalDocument): GridProjection {
  const beats = buildBeats(document.lengthBeats);
  const tracks = TRACK_ROSTER.map((track) => ({
    trackId: track.id,
    name: track.name,
    cells: beats.map((beat) => ({
      beatIndex: beat.index,
      position: beat.position,
      active: document.hits.some(
        (hit) => hit.trackId === track.id && rationalEquals(hit.position, beat.position),
      ),
    })),
  }));
  const offGridHits = document.hits.filter(
    (hit) => !beats.some((beat) => rationalEquals(hit.position, beat.position)),
  );

  return {
    revision: document.revision,
    tempoBpm: document.tempo.bpm,
    meter: { beatsPerBar: document.meter.beatsPerBar, beatUnit: document.meter.beatUnit },
    lengthBeats: document.lengthBeats,
    beats,
    tracks,
    offGridHits,
  };
}

export function playheadBeatFromPositionMs(
  positionMs: number,
  document: MusicalDocument,
): Rational {
  if (!Number.isFinite(positionMs) || positionMs <= 0) return makeRational(0, 1);
  const beatMs = 60_000 / document.tempo.bpm;
  const loopMs = (document.lengthBeats.numerator * beatMs) / document.lengthBeats.denominator;
  const wrappedMs = loopMs > 0 ? positionMs % loopMs : 0;
  const beat = wrappedMs / beatMs;
  return makeRational(Math.round(beat * PLAYHEAD_BEAT_SCALE), PLAYHEAD_BEAT_SCALE);
}

export function projectPlayhead(
  playheadBeat: Rational,
  document: MusicalDocument,
): PlayheadProjection {
  const beat = makeRational(playheadBeat.numerator, playheadBeat.denominator);
  // Cross-products are bounded by MAX_RATIONAL_TERM^2 and stay exact; the ratio is projected geometry.
  const numerator = beat.numerator * document.lengthBeats.denominator;
  const denominator = beat.denominator * document.lengthBeats.numerator;
  return {
    beat,
    barProgress: numerator / denominator,
  };
}
