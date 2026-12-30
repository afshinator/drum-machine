import { type MusicalDocument, parseDocument } from '../music/document';
import { serializeDocument } from './projectPayload';
import { loadProject, saveProject } from './projectPersistence';
import type { ProjectStoragePort } from './projectStoragePort';

function fixtureDocument(): MusicalDocument {
  const result = parseDocument({
    version: 1,
    revision: 6,
    tempo: { bpm: 120 },
    meter: { beatsPerBar: 4, beatUnit: 4 },
    lengthBeats: { numerator: 4, denominator: 1 },
    hits: [{ trackId: 'snare', position: { numerator: 3, denominator: 2 } }],
  });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.document;
}

describe('project persistence outcomes', () => {
  it('saves the authored document and reports success', async () => {
    const saved: string[] = [];
    const storage: ProjectStoragePort = {
      async saveProject(serialized) {
        saved.push(serialized);
      },
      async loadProject() {
        return null;
      },
    };
    const document = fixtureDocument();
    const snapshot = JSON.parse(JSON.stringify(document));

    await expect(saveProject(storage, document)).resolves.toEqual({ ok: true });
    expect(saved).toEqual([serializeDocument(document)]);
    expect(document).toEqual(snapshot);
  });

  it('reports a save failure without changing the document or prior saved payload', async () => {
    const prior = serializeDocument(fixtureDocument());
    let value = prior;
    const failingStorage: ProjectStoragePort = {
      async saveProject() {
        throw new Error('quota exceeded');
      },
      async loadProject() {
        return value;
      },
    };
    const document = fixtureDocument();
    const snapshot = JSON.parse(JSON.stringify(document));

    await expect(saveProject(failingStorage, document)).resolves.toEqual({
      ok: false,
      error: 'quota exceeded',
    });
    expect(document).toEqual(snapshot);
    expect(await failingStorage.loadProject()).toBe(prior);
    value = prior;
  });

  it('loads null when no saved project exists', async () => {
    const storage: ProjectStoragePort = {
      async saveProject() {},
      async loadProject() {
        return null;
      },
    };
    await expect(loadProject(storage)).resolves.toEqual({ ok: true, document: null });
  });

  it('loads and validates a saved document', async () => {
    const document = fixtureDocument();
    const storage: ProjectStoragePort = {
      async saveProject() {},
      async loadProject() {
        return serializeDocument(document);
      },
    };
    await expect(loadProject(storage)).resolves.toEqual({ ok: true, document });
  });

  it('reports malformed, rejected and corrupt loads as errors', async () => {
    const rejected: ProjectStoragePort = {
      async saveProject() {},
      async loadProject() {
        throw new Error('database closed');
      },
    };
    await expect(loadProject(rejected)).resolves.toEqual({ ok: false, error: 'database closed' });

    const corrupt: ProjectStoragePort = {
      async saveProject() {},
      async loadProject() {
        return JSON.stringify({
          version: 2,
          revision: 0,
          tempo: { bpm: 120 },
          meter: { beatsPerBar: 4, beatUnit: 4 },
          lengthBeats: { numerator: 4, denominator: 1 },
          hits: [],
        });
      },
    };
    const corruptResult = await loadProject(corrupt);
    expect(corruptResult.ok).toBe(false);
    if (!corruptResult.ok) {
      expect(corruptResult.error).toContain('document.version');
    }
  });
});
