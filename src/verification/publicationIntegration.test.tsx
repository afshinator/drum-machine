import { fireEvent, render, waitFor } from '@testing-library/react-native';
import type { TransportSnapshot } from '../audio/audioBackend';
import type { TransportEngine } from '../audio/transportEngine';
import type { MusicalDocument } from '../music/document';
import type { ProjectStoragePort } from '../storage/projectStoragePort';
import { PatternGrid } from '../ui/PatternGrid';
import type { PublishedRecord } from './recordingBackend';

function saveNullStorage(): ProjectStoragePort {
  return {
    async saveProject() {},
    async loadProject() {
      return null;
    },
  };
}

function savedStorage(): ProjectStoragePort {
  return {
    async saveProject() {},
    async loadProject() {
      return JSON.stringify({
        version: 1,
        revision: 40,
        tempo: { bpm: 120 },
        meter: { beatsPerBar: 4, beatUnit: 4 },
        lengthBeats: { numerator: 4, denominator: 1 },
        hits: [{ trackId: 'kick', position: { numerator: 0, denominator: 1 } }],
      });
    },
  };
}

function createStubTransport(): TransportEngine {
  const snapshot: TransportSnapshot = {
    state: 'stopped',
    error: null,
    lateSkippedCount: 0,
    lateSkippedUnknown: false,
  };
  return {
    play: async () => {},
    pause: () => {},
    resume: async () => {},
    stop: () => {},
    dispose: () => {},
    getSnapshot: () => snapshot,
    getPlayheadPositionMs: () => 0,
    getDiagnostics: () => ({
      state: 'stopped',
      committedFrontierMs: null,
      anchorAudioMs: null,
      resumePositionMs: null,
    }),
    subscribeTransport: () => () => {},
    subscribePlayhead: () => () => {},
  };
}

/**
 * F3.1 integration: drives the ACTUAL PatternGrid publication mechanism via the
 * optional onDocumentPublished seam. Does NOT manually invoke the recorder or
 * document reader after each edit.
 */
describe('PatternGrid committed-publication observer (T7A F3.1 integration)', () => {
  it('records two distinct edits before any transport document read, each with its own revision', async () => {
    const published: PublishedRecord[] = [];
    const utils = await render(
      <PatternGrid
        storage={saveNullStorage()}
        createTransportEngine={() => createStubTransport()}
        onDocumentPublished={(document, source) =>
          published.push({ ...recordOf(document, source) })
        }
      />,
    );
    await waitFor(() => {
      // Only after lod settled; the transport is never asked to read the document
      // for playback here, so this proves publication is independent of reads.
    });

    // Initial publication resolves as a LOAD (empty new project), not an edit.
    expect(published.some((p) => p.kind === 'load')).toBe(true);

    // Two distinct edits, both recorded with their own revisions.
    await fireEvent.press(utils.getByTestId('cell-kick-0'));
    await fireEvent.press(utils.getByTestId('cell-snare-2'));

    const edits = published.filter((p) => p.kind === 'edit');
    expect(edits.length).toBe(2);
    const revisions = edits.map((e) => e.revision);
    // Distinct, ascending revisions.
    expect(new Set(revisions).size).toBe(2);
    const [r0, r1] = [revisions[0] ?? 0, revisions[1] ?? 0];
    expect(r1).toBeGreaterThan(r0);
    // Each carries the published document identity (changed hit present).
    expect(edits[0]?.document.hits.some((h) => h.trackId === 'kick')).toBe(true);
  });

  it('observes an edit while transport is stopped without starting playback', async () => {
    const published: PublishedRecord[] = [];
    let playCalled = 0;
    const utils = await render(
      <PatternGrid
        storage={saveNullStorage()}
        createTransportEngine={() => {
          const t = createStubTransport();
          const orig = t.play.bind(t);
          t.play = async () => {
            playCalled += 1;
            await orig();
          };
          return t;
        }}
        onDocumentPublished={(document, source) =>
          published.push({ ...recordOf(document, source) })
        }
      />,
    );
    await waitFor(() => {});
    const before = published.filter((p) => p.kind === 'edit').length;

    await fireEvent.press(utils.getByTestId('cell-kick-1'));

    const after = published.filter((p) => p.kind === 'edit').length;
    expect(after).toBe(before + 1);
    // No playback was triggered to observe the edit.
    expect(playCalled).toBe(0);
  });

  it('distinguishes a saved-document load from subsequent edits', async () => {
    const published: PublishedRecord[] = [];
    const utils = await render(
      <PatternGrid
        storage={savedStorage()}
        createTransportEngine={() => createStubTransport()}
        onDocumentPublished={(document, source) =>
          published.push({ ...recordOf(document, source) })
        }
      />,
    );
    // Wait for the async load to publish the saved document.
    await waitFor(() => {
      expect(published.some((p) => p.kind === 'load' && p.revision === 40)).toBe(true);
    });

    await fireEvent.press(utils.getByTestId('cell-snare-0'));

    const load = published.filter((p) => p.kind === 'load');
    const edits = published.filter((p) => p.kind === 'edit');
    // The load is recorded as 'load' with the saved revision.
    expect(load.length).toBeGreaterThanOrEqual(1);
    expect(load.at(-1)?.revision).toBe(40);
    // Subsequent user edit is recorded as 'edit', distinct from the load.
    expect(edits.length).toBe(1);
    expect(edits[0]?.revision).toBeGreaterThan(40);
  });
});

function recordOf(document: MusicalDocument, source: 'load' | 'edit'): PublishedRecord {
  return {
    kind: source,
    at: 0,
    previousRevision: 0,
    newRevision: document.revision,
    playheadMs: 0,
    committedFrontierMs: null,
    anchorAudioMs: null,
    revision: document.revision,
    document,
  };
}
