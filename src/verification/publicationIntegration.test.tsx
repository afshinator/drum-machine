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
 * document reader after each edit. Retains the ACTUAL getDocument provider
 * passed to createTransportEngine and, inside each publication callback,
 * asserts that provider returns the same document/revision as the callback
 * argument (a read-only assertion, not a recording trigger).
 */
describe('PatternGrid committed-publication observer (T7A F3.1 integration)', () => {
  it('records two distinct edits before any transport document read, each with its own revision', async () => {
    const published: PublishedRecord[] = [];
    let provider: (() => MusicalDocument) | null = null;
    const utils = await render(
      <PatternGrid
        storage={saveNullStorage()}
        createTransportEngine={(getDocument) => {
          provider = getDocument;
          return createStubTransport();
        }}
        onDocumentPublished={(document, source) => {
          // Assertion (read-only): the transport provider reflects the same doc/revision.
          expect(provider?.().revision).toBe(document.revision);
          published.push({ ...recordOf(document, source) });
        }}
      />,
    );
    await waitFor(() => {
      expect(provider).not.toBeNull();
    });

    expect(published.some((p) => p.kind === 'load')).toBe(true);

    await fireEvent.press(utils.getByTestId('cell-kick-0'));
    await fireEvent.press(utils.getByTestId('cell-snare-2'));

    const edits = published.filter((p) => p.kind === 'edit');
    expect(edits.length).toBe(2);
    const revisions = edits.map((e) => e.revision);
    expect(new Set(revisions).size).toBe(2);
    const [r0, r1] = [revisions[0] ?? 0, revisions[1] ?? 0];
    expect(r1).toBeGreaterThan(r0);
    expect(edits[0]?.document.hits.some((h) => h.trackId === 'kick')).toBe(true);
  });

  it('observes an edit while transport is stopped without starting playback', async () => {
    const published: PublishedRecord[] = [];
    let playCalled = 0;
    let provider: (() => MusicalDocument) | null = null;
    const utils = await render(
      <PatternGrid
        storage={saveNullStorage()}
        createTransportEngine={(getDocument) => {
          provider = getDocument;
          const t = createStubTransport();
          const orig = t.play.bind(t);
          t.play = async () => {
            playCalled += 1;
            await orig();
          };
          return t;
        }}
        onDocumentPublished={(document, source) => {
          expect(provider?.().revision).toBe(document.revision);
          published.push({ ...recordOf(document, source) });
        }}
      />,
    );
    await waitFor(() => {
      expect(provider).not.toBeNull();
    });
    const before = published.filter((p) => p.kind === 'edit').length;

    await fireEvent.press(utils.getByTestId('cell-kick-1'));

    const after = published.filter((p) => p.kind === 'edit').length;
    expect(after).toBe(before + 1);
    expect(playCalled).toBe(0);
  });

  it('distinguishes a saved-document load from subsequent edits', async () => {
    const published: PublishedRecord[] = [];
    let provider: (() => MusicalDocument) | null = null;
    const utils = await render(
      <PatternGrid
        storage={savedStorage()}
        createTransportEngine={(getDocument) => {
          provider = getDocument;
          return createStubTransport();
        }}
        onDocumentPublished={(document, source) => {
          expect(provider?.().revision).toBe(document.revision);
          published.push({ ...recordOf(document, source) });
        }}
      />,
    );
    await waitFor(() => {
      expect(published.some((p) => p.kind === 'load' && p.revision === 40)).toBe(true);
    });

    await fireEvent.press(utils.getByTestId('cell-snare-0'));

    const load = published.filter((p) => p.kind === 'load');
    const edits = published.filter((p) => p.kind === 'edit');
    expect(load.length).toBeGreaterThanOrEqual(1);
    expect(load.at(-1)?.revision).toBe(40);
    expect(edits.length).toBe(1);
    expect(edits[0]?.revision).toBeGreaterThan(40);
  });

  it('keeps the transport provider in sync across undo and redo (F3.1)', async () => {
    const published: PublishedRecord[] = [];
    let provider: (() => MusicalDocument) | null = null;
    const utils = await render(
      <PatternGrid
        storage={saveNullStorage()}
        createTransportEngine={(getDocument) => {
          provider = getDocument;
          return createStubTransport();
        }}
        onDocumentPublished={(document, source) => {
          expect(provider?.().revision).toBe(document.revision);
          published.push({ ...recordOf(document, source) });
        }}
      />,
    );
    await waitFor(() => {
      expect(provider).not.toBeNull();
    });

    await fireEvent.press(utils.getByTestId('cell-kick-0'));
    await fireEvent.press(utils.getByTestId('cell-snare-0'));
    const editRevsBeforeUndo = published.filter((p) => p.kind === 'edit').map((p) => p.revision);
    expect(editRevsBeforeUndo.length).toBe(2);

    await fireEvent.press(utils.getByTestId('undo-button'));
    await fireEvent.press(utils.getByTestId('redo-button'));

    const editRevsAfter = published.filter((p) => p.kind === 'edit').map((p) => p.revision);
    // Undo then redo produced two further publications, each in sync with provider.
    expect(editRevsAfter.length).toBe(4);
    expect(new Set(editRevsAfter).size).toBeGreaterThan(1);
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
