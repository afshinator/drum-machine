import { type MusicalDocument, parseDocument } from '../music/document';
import { parseSerializedDocument, serializeDocument } from './projectPayload';

function fixtureDocument(): MusicalDocument {
  const result = parseDocument({
    version: 1,
    revision: 4,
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

describe('project payload codec', () => {
  it('serializes authored musical document fields only', () => {
    const document = fixtureDocument();
    const payload = JSON.parse(serializeDocument(document)) as Record<string, unknown>;

    expect(Object.keys(payload).sort()).toEqual([
      'hits',
      'lengthBeats',
      'meter',
      'revision',
      'tempo',
      'version',
    ]);
    expect(payload).toEqual({
      version: 1,
      revision: 4,
      tempo: { bpm: 120 },
      meter: { beatsPerBar: 4, beatUnit: 4 },
      lengthBeats: { numerator: 4, denominator: 1 },
      hits: [
        { trackId: 'kick', position: { numerator: 0, denominator: 1 } },
        { trackId: 'kick', position: { numerator: 2, denominator: 1 } },
      ],
    });
  });

  it('round-trips a saved document through parseSerializedDocument', () => {
    const document = fixtureDocument();
    expect(parseSerializedDocument(serializeDocument(document))).toEqual({
      ok: true,
      document,
    });
  });

  it('rejects malformed JSON, unsupported versions and unknown fields with errors', () => {
    const invalidJson = parseSerializedDocument('{not json');
    expect(invalidJson.ok).toBe(false);
    if (!invalidJson.ok) {
      expect(invalidJson.errors[0]?.path).toBe('document');
      expect(invalidJson.errors[0]?.message).toMatch(/invalid JSON/);
    }

    const unsupported = parseSerializedDocument(
      JSON.stringify({
        version: 2,
        revision: 0,
        tempo: { bpm: 120 },
        meter: { beatsPerBar: 4, beatUnit: 4 },
        lengthBeats: { numerator: 4, denominator: 1 },
        hits: [],
      }),
    );
    expect(unsupported.ok).toBe(false);
    if (!unsupported.ok) {
      expect(unsupported.errors).toContainEqual({
        path: 'document.version',
        message: expect.stringContaining('unsupported document version 2'),
      });
    }

    const unknownField = parseSerializedDocument(
      JSON.stringify({
        version: 1,
        revision: 0,
        tempo: { bpm: 120 },
        meter: { beatsPerBar: 4, beatUnit: 4 },
        lengthBeats: { numerator: 4, denominator: 1 },
        hits: [],
        undoStack: [],
      }),
    );
    expect(unknownField.ok).toBe(false);
    if (!unknownField.ok) {
      expect(unknownField.errors).toContainEqual({
        path: 'document',
        message: expect.stringMatching(/unknown field\(s\): undoStack/),
      });
    }
  });
});
