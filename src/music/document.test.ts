import { createInitialDocument, type DocumentError, parseDocument } from './document';
import { MAX_RATIONAL_TERM, makeRational, rationalEquals } from './rational';

function validRaw(): Record<string, unknown> {
  return {
    version: 1,
    revision: 0,
    tempo: { bpm: 120 },
    meter: { beatsPerBar: 4, beatUnit: 4 },
    lengthBeats: { numerator: 4, denominator: 1 },
    hits: [{ trackId: 'kick', position: { numerator: 0, denominator: 1 } }],
  };
}

function parseErrors(input: unknown): readonly DocumentError[] {
  const result = parseDocument(input);
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error('expected document parse to fail');
  return result.errors;
}

function expectError(input: unknown, path: string, pattern: RegExp): void {
  expect(parseErrors(input)).toContainEqual({ path, message: expect.stringMatching(pattern) });
}

describe('musical document boundary', () => {
  it('creates the P2 initial document with fixed tempo, meter, length and roster', () => {
    const document = createInitialDocument();
    expect(document).toEqual({
      version: 1,
      revision: 0,
      tempo: { bpm: 120 },
      meter: { beatsPerBar: 4, beatUnit: 4 },
      lengthBeats: { numerator: 4, denominator: 1 },
      hits: [],
    });
  });

  it('round-trips a valid document through JSON', () => {
    const document = createInitialDocument();
    const result = parseDocument(JSON.parse(JSON.stringify(document)));
    expect(result).toEqual({ ok: true, document });
  });

  it('accepts non-integer exact rational positions and preserves exact arithmetic', () => {
    const raw = validRaw();
    raw.hits = [
      { trackId: 'snare', position: { numerator: 3, denominator: 2 } },
      { trackId: 'kick', position: { numerator: 2, denominator: 6 } },
      { trackId: 'kick', position: { numerator: 0, denominator: 1 } },
    ];
    const result = parseDocument(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.document.hits).toEqual([
      { trackId: 'kick', position: { numerator: 0, denominator: 1 } },
      { trackId: 'kick', position: { numerator: 1, denominator: 3 } },
      { trackId: 'snare', position: { numerator: 3, denominator: 2 } },
    ]);
    const thirdBeat = result.document.hits[1];
    expect(thirdBeat && rationalEquals(thirdBeat.position, makeRational(2, 6))).toBe(true);
    expect(thirdBeat && rationalEquals(thirdBeat.position, makeRational(1, 3))).toBe(true);
    expect(thirdBeat && rationalEquals(thirdBeat.position, makeRational(1, 2))).toBe(false);
  });

  it('rejects an unsupported document version with an actionable error', () => {
    const raw = { ...validRaw(), version: 2 };
    expectError(raw, 'document.version', /unsupported document version 2; supported version is 1/);
  });

  it('rejects unknown top-level and nested fields', () => {
    expectError({ ...validRaw(), extra: true }, 'document', /unknown field\(s\): extra/);
    expectError(
      {
        ...validRaw(),
        hits: [
          {
            trackId: 'kick',
            position: { numerator: 0, denominator: 1 },
            flam: true,
          },
        ],
      },
      'document.hits[0]',
      /unknown field\(s\): flam/,
    );
  });

  it('rejects invalid rational positions with field-level errors', () => {
    const hitWithPosition = (numerator: number, denominator: number) => {
      const raw = validRaw();
      raw.hits = [{ trackId: 'kick', position: { numerator, denominator } }];
      return raw;
    };

    expectError(
      hitWithPosition(1.5, 2),
      'document.hits[0].position.numerator',
      /must be an integer, received 1.5/,
    );
    expectError(
      hitWithPosition(1, 0),
      'document.hits[0].position.denominator',
      /must be positive, received 0/,
    );
    expectError(
      hitWithPosition(1, -2),
      'document.hits[0].position.denominator',
      /must be positive, received -2/,
    );
    expectError(
      hitWithPosition(MAX_RATIONAL_TERM + 1, 1),
      'document.hits[0].position.numerator',
      /must be within exact bound 67108863/,
    );
    expectError(
      hitWithPosition(-1, 2),
      'document.hits[0].position',
      /position -1\/2 must not be negative/,
    );
    expectError(
      hitWithPosition(4, 1),
      'document.hits[0].position',
      /position 4\/1 must be before pattern length 4\/1/,
    );
  });

  it('rejects unknown tracks and duplicate hits', () => {
    const unknownTrack = validRaw();
    unknownTrack.hits = [{ trackId: 'clap', position: { numerator: 0, denominator: 1 } }];
    expectError(
      unknownTrack,
      'document.hits[0].trackId',
      /unknown track "clap"; roster is kick, snare/,
    );

    const duplicate = validRaw();
    duplicate.hits = [
      { trackId: 'kick', position: { numerator: 1, denominator: 3 } },
      { trackId: 'kick', position: { numerator: 2, denominator: 6 } },
    ];
    expectError(duplicate, 'document.hits[1]', /duplicate hit for track "kick" at 1\/3/);
  });

  it('rejects unsupported tempo, meter and pattern length', () => {
    expectError(
      { ...validRaw(), tempo: { bpm: 90 } },
      'document.tempo.bpm',
      /unsupported tempo 90; P2 supports 120 BPM/,
    );
    expectError(
      { ...validRaw(), meter: { beatsPerBar: 3, beatUnit: 4 } },
      'document.meter',
      /unsupported meter 3\/4; P2 supports 4\/4/,
    );
    expectError(
      { ...validRaw(), lengthBeats: { numerator: 8, denominator: 1 } },
      'document.lengthBeats',
      /unsupported pattern length 8\/1; P2 supports 4\/1 beats/,
    );
  });

  it('rejects malformed structural input and negative revisions', () => {
    expectError({ ...validRaw(), revision: -1 }, 'document.revision', /non-negative integer/);
    expectError(
      { ...validRaw(), tempo: { bpm: 'fast' } },
      'document.tempo.bpm',
      /expected number/i,
    );
  });

  it('rejects revisions outside the safe integer range', () => {
    expectError(
      { ...validRaw(), revision: Number.MAX_SAFE_INTEGER + 1 },
      'document.revision',
      /must be a non-negative integer no greater than 9007199254740991, received 9007199254740992/,
    );
    const atLimit = parseDocument({ ...validRaw(), revision: Number.MAX_SAFE_INTEGER });
    expect(atLimit.ok).toBe(true);
    if (atLimit.ok) expect(atLimit.document.revision).toBe(Number.MAX_SAFE_INTEGER);
  });
});
