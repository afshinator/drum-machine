import { z } from 'zod';
import {
  compareRationals,
  denominatorProblem,
  makeRational,
  numeratorProblem,
  type Rational,
  rationalEquals,
} from './rational';

export const DOCUMENT_VERSION = 1;
export const MAX_REVISION = Number.MAX_SAFE_INTEGER;
export const SUPPORTED_TEMPO_BPM = 120;
export const SUPPORTED_METER = { beatsPerBar: 4, beatUnit: 4 } as const;
export const SUPPORTED_LENGTH_BEATS = makeRational(4, 1);
export const ZERO_RATIONAL = makeRational(0, 1);

export const TRACK_ROSTER = [
  { id: 'kick', name: 'Kick' },
  { id: 'snare', name: 'Snare' },
] as const;

export type TrackId = (typeof TRACK_ROSTER)[number]['id'];

export type Hit = {
  readonly trackId: TrackId;
  readonly position: Rational;
};

export type MusicalDocument = {
  readonly version: typeof DOCUMENT_VERSION;
  readonly revision: number;
  readonly tempo: { readonly bpm: typeof SUPPORTED_TEMPO_BPM };
  readonly meter: {
    readonly beatsPerBar: typeof SUPPORTED_METER.beatsPerBar;
    readonly beatUnit: typeof SUPPORTED_METER.beatUnit;
  };
  readonly lengthBeats: Rational;
  readonly hits: readonly Hit[];
};

export type DocumentError = {
  readonly path: string;
  readonly message: string;
};

export type DocumentParseResult =
  | { readonly ok: true; readonly document: MusicalDocument }
  | { readonly ok: false; readonly errors: readonly DocumentError[] };

const rationalInputSchema = z.strictObject({
  numerator: z.number(),
  denominator: z.number(),
});

const rawDocumentSchema = z.strictObject({
  version: z.number(),
  revision: z.number(),
  tempo: z.strictObject({ bpm: z.number() }),
  meter: z.strictObject({ beatsPerBar: z.number(), beatUnit: z.number() }),
  lengthBeats: rationalInputSchema,
  hits: z.array(
    z.strictObject({
      trackId: z.string(),
      position: rationalInputSchema,
    }),
  ),
});

export function formatRational(value: Rational): string {
  return `${value.numerator}/${value.denominator}`;
}

export function isTrackId(value: string): value is TrackId {
  return TRACK_ROSTER.some((track) => track.id === value);
}

export function createInitialDocument(): MusicalDocument {
  return {
    version: DOCUMENT_VERSION,
    revision: 0,
    tempo: { bpm: SUPPORTED_TEMPO_BPM },
    meter: { beatsPerBar: SUPPORTED_METER.beatsPerBar, beatUnit: SUPPORTED_METER.beatUnit },
    lengthBeats: SUPPORTED_LENGTH_BEATS,
    hits: [],
  };
}

function trackOrder(trackId: TrackId): number {
  const index = TRACK_ROSTER.findIndex((track) => track.id === trackId);
  return index === -1 ? TRACK_ROSTER.length : index;
}

export function sortHits(hits: readonly Hit[]): Hit[] {
  return [...hits].sort((a, b) => {
    const trackDifference = trackOrder(a.trackId) - trackOrder(b.trackId);
    if (trackDifference !== 0) return trackDifference;
    return compareRationals(a.position, b.position);
  });
}

export function validateHitPlacement(
  trackId: string,
  position: Rational,
  lengthBeats: Rational,
): string | null {
  if (!isTrackId(trackId)) {
    return `unknown track "${trackId}"; roster is ${TRACK_ROSTER.map((track) => track.id).join(', ')}`;
  }
  if (compareRationals(position, ZERO_RATIONAL) < 0) {
    return `position ${formatRational(position)} must not be negative`;
  }
  if (compareRationals(position, lengthBeats) >= 0) {
    return `position ${formatRational(position)} must be before pattern length ${formatRational(lengthBeats)}`;
  }
  return null;
}

function formatPath(segments: readonly PropertyKey[]): string {
  let path = 'document';
  for (const segment of segments) {
    path += typeof segment === 'number' ? `[${segment}]` : `.${String(segment)}`;
  }
  return path;
}

function readRational(
  raw: { numerator: number; denominator: number },
  path: string,
  errors: DocumentError[],
): Rational | null {
  const numeratorError = numeratorProblem(raw.numerator);
  if (numeratorError) {
    errors.push({ path: `${path}.numerator`, message: numeratorError });
  }
  const denominatorError = denominatorProblem(raw.denominator);
  if (denominatorError) {
    errors.push({ path: `${path}.denominator`, message: denominatorError });
  }
  if (numeratorError || denominatorError) return null;
  return makeRational(raw.numerator, raw.denominator);
}

export function parseDocument(input: unknown): DocumentParseResult {
  const parsed = rawDocumentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => {
        if (issue.code === 'unrecognized_keys') {
          return {
            path: formatPath(issue.path),
            message: `unknown field(s): ${issue.keys.join(', ')}`,
          };
        }
        return { path: formatPath(issue.path), message: issue.message };
      }),
    };
  }

  const raw = parsed.data;
  const errors: DocumentError[] = [];

  if (raw.version !== DOCUMENT_VERSION) {
    errors.push({
      path: 'document.version',
      message: `unsupported document version ${raw.version}; supported version is ${DOCUMENT_VERSION}`,
    });
  }
  if (!Number.isSafeInteger(raw.revision) || raw.revision < 0) {
    errors.push({
      path: 'document.revision',
      message: `must be a non-negative integer no greater than ${MAX_REVISION}, received ${raw.revision}`,
    });
  }
  if (raw.tempo.bpm !== SUPPORTED_TEMPO_BPM) {
    errors.push({
      path: 'document.tempo.bpm',
      message: `unsupported tempo ${raw.tempo.bpm}; P2 supports ${SUPPORTED_TEMPO_BPM} BPM`,
    });
  }
  if (
    raw.meter.beatsPerBar !== SUPPORTED_METER.beatsPerBar ||
    raw.meter.beatUnit !== SUPPORTED_METER.beatUnit
  ) {
    errors.push({
      path: 'document.meter',
      message: `unsupported meter ${raw.meter.beatsPerBar}/${raw.meter.beatUnit}; P2 supports ${SUPPORTED_METER.beatsPerBar}/${SUPPORTED_METER.beatUnit}`,
    });
  }

  const parsedLength = readRational(raw.lengthBeats, 'document.lengthBeats', errors);
  if (parsedLength && !rationalEquals(parsedLength, SUPPORTED_LENGTH_BEATS)) {
    errors.push({
      path: 'document.lengthBeats',
      message: `unsupported pattern length ${formatRational(parsedLength)}; P2 supports ${formatRational(SUPPORTED_LENGTH_BEATS)} beats`,
    });
  }
  const effectiveLength = parsedLength ?? SUPPORTED_LENGTH_BEATS;

  const seenHits = new Set<string>();
  const hits: Hit[] = [];
  raw.hits.forEach((rawHit, index) => {
    const hitPath = `document.hits[${index}]`;
    const trackId = rawHit.trackId;
    const trackIsKnown = isTrackId(trackId);
    if (!trackIsKnown) {
      errors.push({
        path: `${hitPath}.trackId`,
        message: `unknown track "${trackId}"; roster is ${TRACK_ROSTER.map((track) => track.id).join(', ')}`,
      });
    }
    const position = readRational(rawHit.position, `${hitPath}.position`, errors);
    if (position === null) return;
    if (compareRationals(position, ZERO_RATIONAL) < 0) {
      errors.push({
        path: `${hitPath}.position`,
        message: `position ${formatRational(position)} must not be negative`,
      });
      return;
    }
    if (compareRationals(position, effectiveLength) >= 0) {
      errors.push({
        path: `${hitPath}.position`,
        message: `position ${formatRational(position)} must be before pattern length ${formatRational(effectiveLength)}`,
      });
      return;
    }
    if (!trackIsKnown) return;
    const key = `${trackId}:${position.numerator}/${position.denominator}`;
    if (seenHits.has(key)) {
      errors.push({
        path: hitPath,
        message: `duplicate hit for track "${trackId}" at ${formatRational(position)}`,
      });
      return;
    }
    seenHits.add(key);
    hits.push({ trackId, position });
  });

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    document: {
      version: DOCUMENT_VERSION,
      revision: raw.revision,
      tempo: { bpm: SUPPORTED_TEMPO_BPM },
      meter: { beatsPerBar: SUPPORTED_METER.beatsPerBar, beatUnit: SUPPORTED_METER.beatUnit },
      lengthBeats: parsedLength ?? SUPPORTED_LENGTH_BEATS,
      hits: sortHits(hits),
    },
  };
}
