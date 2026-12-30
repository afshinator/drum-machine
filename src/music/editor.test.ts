import {
  createInitialDocument,
  MAX_REVISION,
  type MusicalDocument,
  type TrackId,
} from './document';
import {
  applyCommand,
  canRedo,
  canUndo,
  createEditorState,
  type EditorState,
  type EditResult,
  type HitToggleCommand,
  redo,
  undo,
} from './editor';
import { makeRational } from './rational';

const kickFirstBeat: HitToggleCommand = {
  type: 'toggleHit',
  trackId: 'kick',
  position: makeRational(0, 1),
};

const snareThirdBeat: HitToggleCommand = {
  type: 'toggleHit',
  trackId: 'snare',
  position: makeRational(2, 1),
};

function applyOk(state: EditorState, command: HitToggleCommand): EditorState {
  const result = applyCommand(state, command);
  if (!result.ok) throw new Error(`unexpected invalid command: ${result.error}`);
  return result.state;
}

function snapshotState(state: EditorState): {
  document: MusicalDocument;
  undoStack: readonly MusicalDocument[];
  redoStack: readonly MusicalDocument[];
} {
  return JSON.parse(
    JSON.stringify({
      document: state.document,
      undoStack: state.undoStack,
      redoStack: state.redoStack,
    }),
  ) as {
    document: MusicalDocument;
    undoStack: readonly MusicalDocument[];
    redoStack: readonly MusicalDocument[];
  };
}

function assertInvalidEditPreservesState(
  before: EditorState,
  run: (state: EditorState) => EditResult,
): Extract<EditResult, { ok: false }> {
  const snapshot = snapshotState(before);
  const result = run(before);
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error('expected invalid command result');
  expect(result.state.document).toEqual(snapshot.document);
  expect(result.state.undoStack).toEqual(snapshot.undoStack);
  expect(result.state.redoStack).toEqual(snapshot.redoStack);
  expect(snapshotState(before)).toEqual(snapshot);
  return result;
}

describe('hit toggle editor', () => {
  it('adds one nominal hit at its exact position and advances the revision once', () => {
    const result = applyCommand(createEditorState(), kickFirstBeat);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.document.hits).toEqual([
      { trackId: 'kick', position: { numerator: 0, denominator: 1 } },
    ]);
    expect(result.state.document.revision).toBe(1);
    expect(result.state.undoStack).toHaveLength(1);
    expect(result.state.redoStack).toEqual([]);
  });

  it('removes the same hit on a second toggle while the revision keeps increasing', () => {
    const added = applyOk(createEditorState(), kickFirstBeat);
    const removed = applyOk(added, kickFirstBeat);
    expect(removed.document.hits).toEqual([]);
    expect(removed.document.revision).toBe(2);
    expect(removed.undoStack).toHaveLength(2);
  });

  it('groups undo per hit edit and redoes in order', () => {
    const oneEdit = applyOk(createEditorState(), kickFirstBeat);
    const twoEdits = applyOk(oneEdit, snareThirdBeat);

    const undoneSnare = undo(twoEdits);
    expect(undoneSnare.document.hits).toEqual([
      { trackId: 'kick', position: { numerator: 0, denominator: 1 } },
    ]);
    expect(undoneSnare.document.revision).toBe(3);

    const undoneKick = undo(undoneSnare);
    expect(undoneKick.document.hits).toEqual([]);
    expect(undoneKick.document.revision).toBe(4);
    expect(canUndo(undoneKick)).toBe(false);
    expect(canRedo(undoneKick)).toBe(true);

    const redoneKick = redo(undoneKick);
    expect(redoneKick.document.hits).toEqual([
      { trackId: 'kick', position: { numerator: 0, denominator: 1 } },
    ]);
    expect(redoneKick.document.revision).toBe(5);

    const redoneSnare = redo(redoneKick);
    expect(redoneSnare.document.hits).toEqual([
      { trackId: 'kick', position: { numerator: 0, denominator: 1 } },
      { trackId: 'snare', position: { numerator: 2, denominator: 1 } },
    ]);
    expect(redoneSnare.document.revision).toBe(6);
    expect(canRedo(redoneSnare)).toBe(false);
  });

  it('keeps revisions monotonic even when content returns to an earlier state', () => {
    const initial = createInitialDocument();
    const added = applyOk(createEditorState(initial), kickFirstBeat);
    const removed = applyOk(added, kickFirstBeat);
    expect(removed.document.hits).toEqual(initial.hits);
    expect(removed.document.revision).toBe(2);

    const undone = undo(removed);
    expect(undone.document.hits).toEqual(added.document.hits);
    expect(undone.document.revision).toBe(3);

    const undoneAgain = undo(undone);
    expect(undoneAgain.document.hits).toEqual(initial.hits);
    expect(undoneAgain.document.revision).toBe(4);
  });

  it('clears redo history when a new edit follows an undo', () => {
    const added = applyOk(createEditorState(), kickFirstBeat);
    const undone = undo(added);
    expect(canRedo(undone)).toBe(true);
    const edited = applyOk(undone, snareThirdBeat);
    expect(edited.redoStack).toEqual([]);
    expect(canRedo(edited)).toBe(false);
  });

  it('treats equivalent exact rational positions as the same hit', () => {
    const added = applyOk(createEditorState(), {
      type: 'toggleHit',
      trackId: 'kick',
      position: makeRational(1, 3),
    });
    expect(added.document.hits).toEqual([
      { trackId: 'kick', position: { numerator: 1, denominator: 3 } },
    ]);
    const removed = applyOk(added, {
      type: 'toggleHit',
      trackId: 'kick',
      position: makeRational(2, 6),
    });
    expect(removed.document.hits).toEqual([]);
    expect(removed.document.revision).toBe(2);
  });

  it('leaves document and undo/redo history structurally unchanged on invalid commands', () => {
    const withHistory = undo(applyOk(applyOk(createEditorState(), kickFirstBeat), snareThirdBeat));
    const before: EditorState = withHistory;

    const unknownTrack = {
      type: 'toggleHit',
      trackId: 'clap' as TrackId,
      position: makeRational(1, 1),
    } satisfies HitToggleCommand;
    assertInvalidEditPreservesState(before, (state) => applyCommand(state, unknownTrack));

    const outOfRange: HitToggleCommand = {
      type: 'toggleHit',
      trackId: 'kick',
      position: makeRational(4, 1),
    };
    assertInvalidEditPreservesState(before, (state) => applyCommand(state, outOfRange));

    const negative: HitToggleCommand = {
      type: 'toggleHit',
      trackId: 'kick',
      position: makeRational(-1, 2),
    };
    assertInvalidEditPreservesState(before, (state) => applyCommand(state, negative));

    const zeroDenominator = {
      type: 'toggleHit',
      trackId: 'kick',
      position: { numerator: 1, denominator: 0 },
    } satisfies HitToggleCommand;
    const invalidRational = assertInvalidEditPreservesState(before, (state) =>
      applyCommand(state, zeroDenominator),
    );
    expect(invalidRational.error).toMatch(/denominator must be positive/);
  });

  it('refuses to advance a document revision beyond the safe integer limit without changing state', () => {
    const atLimit: MusicalDocument = { ...createInitialDocument(), revision: MAX_REVISION };
    const state = createEditorState(atLimit);
    const result = applyCommand(state, kickFirstBeat);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(
      /revision 9007199254740991 cannot advance beyond 9007199254740991/,
    );
    expect(result.state).toBe(state);
  });

  it('holds undo and redo unchanged at the revision limit', () => {
    const base = createInitialDocument();
    const atLimit: MusicalDocument = {
      ...base,
      revision: MAX_REVISION,
      hits: [{ trackId: 'kick', position: makeRational(0, 1) }],
    };
    const state: EditorState = { document: atLimit, undoStack: [base], redoStack: [base] };
    expect(undo(state)).toBe(state);
    expect(redo(state)).toBe(state);
  });

  it('deliberate fault: the unchanged-state invariant rejects an invalid command that bumps the revision', () => {
    const before = createEditorState();
    const faultyApply = (state: EditorState): EditResult => ({
      ok: false,
      error: 'simulated fault: invalid command mutated the document',
      state: {
        ...state,
        document: { ...state.document, revision: state.document.revision + 1 } as MusicalDocument,
      },
    });
    expect(() => assertInvalidEditPreservesState(before, faultyApply)).toThrow();
  });

  it('deliberate fault: the unchanged-state invariant detects an in-place mutation of the pre-command document', () => {
    const before = createEditorState();
    const faultyApply = (state: EditorState): EditResult => {
      const mutableDocument = state.document as { revision: number };
      mutableDocument.revision += 1;
      return { ok: false, error: 'simulated fault: in-place mutation', state };
    };
    expect(() => assertInvalidEditPreservesState(before, faultyApply)).toThrow();
  });
});
