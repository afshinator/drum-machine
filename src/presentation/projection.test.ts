import { type MusicalDocument, parseDocument } from '../music/document';
import { makeRational } from '../music/rational';
import { projectGrid, projectPlayhead } from './projection';

const fixtureRaw = {
  version: 1,
  revision: 3,
  tempo: { bpm: 120 },
  meter: { beatsPerBar: 4, beatUnit: 4 },
  lengthBeats: { numerator: 4, denominator: 1 },
  hits: [
    { trackId: 'kick', position: { numerator: 0, denominator: 1 } },
    { trackId: 'kick', position: { numerator: 2, denominator: 1 } },
    { trackId: 'snare', position: { numerator: 3, denominator: 2 } },
  ],
};

function fixtureDocument(): MusicalDocument {
  const result = parseDocument(fixtureRaw);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.document;
}

describe('geometry-independent grid projection', () => {
  it('projects beats, tracks and cells in beat space with exact rational positions', () => {
    expect(projectGrid(fixtureDocument())).toEqual({
      revision: 3,
      tempoBpm: 120,
      meter: { beatsPerBar: 4, beatUnit: 4 },
      lengthBeats: { numerator: 4, denominator: 1 },
      beats: [
        { index: 0, position: { numerator: 0, denominator: 1 } },
        { index: 1, position: { numerator: 1, denominator: 1 } },
        { index: 2, position: { numerator: 2, denominator: 1 } },
        { index: 3, position: { numerator: 3, denominator: 1 } },
      ],
      tracks: [
        {
          trackId: 'kick',
          name: 'Kick',
          cells: [
            { beatIndex: 0, position: { numerator: 0, denominator: 1 }, active: true },
            { beatIndex: 1, position: { numerator: 1, denominator: 1 }, active: false },
            { beatIndex: 2, position: { numerator: 2, denominator: 1 }, active: true },
            { beatIndex: 3, position: { numerator: 3, denominator: 1 }, active: false },
          ],
        },
        {
          trackId: 'snare',
          name: 'Snare',
          cells: [
            { beatIndex: 0, position: { numerator: 0, denominator: 1 }, active: false },
            { beatIndex: 1, position: { numerator: 1, denominator: 1 }, active: false },
            { beatIndex: 2, position: { numerator: 2, denominator: 1 }, active: false },
            { beatIndex: 3, position: { numerator: 3, denominator: 1 }, active: false },
          ],
        },
      ],
      offGridHits: [{ trackId: 'snare', position: { numerator: 3, denominator: 2 } }],
    });
  });

  it('alternate-projection fixture: the same snapshot yields circular angles without an alternate view UI', () => {
    // Hand-derived: length 4 beats -> 360 degrees; beat 0 -> 0, beat 2 -> 180, beat 3/2 -> 135.
    const projectCircularAlternate = (document: MusicalDocument) =>
      document.hits.map((hit) => ({
        trackId: hit.trackId,
        angleDegrees:
          (hit.position.numerator * 360) /
          (hit.position.denominator * document.lengthBeats.numerator),
      }));

    const document = fixtureDocument();
    expect(projectCircularAlternate(document)).toEqual([
      { trackId: 'kick', angleDegrees: 0 },
      { trackId: 'kick', angleDegrees: 180 },
      { trackId: 'snare', angleDegrees: 135 },
    ]);
    expect(document.revision).toBe(3);
  });

  it('projects the playhead independently without changing the document revision', () => {
    const document = fixtureDocument();
    const snapshot = JSON.parse(JSON.stringify(document));

    // 3/2 beats over a 4-beat bar = 3/8 of the bar.
    expect(projectPlayhead(makeRational(3, 2), document)).toEqual({
      beat: { numerator: 3, denominator: 2 },
      barFraction: { numerator: 3, denominator: 8 },
    });
    // Beat 2 over 4 beats = 1/2 of the bar.
    expect(projectPlayhead(makeRational(2, 1), document).barFraction).toEqual({
      numerator: 1,
      denominator: 2,
    });
    expect(document.revision).toBe(3);
    expect(document).toEqual(snapshot);
  });
});
