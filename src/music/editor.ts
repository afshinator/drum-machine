import {
  createInitialDocument,
  MAX_REVISION,
  type MusicalDocument,
  sortHits,
  type TrackId,
  validateHitPlacement,
} from './document';
import {
  denominatorProblem,
  makeRational,
  numeratorProblem,
  type Rational,
  rationalEquals,
} from './rational';

export type HitToggleCommand = {
  readonly type: 'toggleHit';
  readonly trackId: TrackId;
  readonly position: Rational;
};

export type EditorState = {
  readonly document: MusicalDocument;
  readonly undoStack: readonly MusicalDocument[];
  readonly redoStack: readonly MusicalDocument[];
};

export type EditResult =
  | { readonly ok: true; readonly state: EditorState }
  | { readonly ok: false; readonly error: string; readonly state: EditorState };

export function createEditorState(
  document: MusicalDocument = createInitialDocument(),
): EditorState {
  return { document, undoStack: [], redoStack: [] };
}

export function canUndo(state: EditorState): boolean {
  return state.undoStack.length > 0;
}

export function canRedo(state: EditorState): boolean {
  return state.redoStack.length > 0;
}

function advanceRevision(current: number): number | null {
  if (!Number.isSafeInteger(current) || current >= MAX_REVISION) return null;
  return current + 1;
}

export function applyCommand(state: EditorState, command: HitToggleCommand): EditResult {
  const commandType: string = command.type;
  if (commandType !== 'toggleHit') {
    return { ok: false, error: `unsupported command type "${commandType}"`, state };
  }

  const positionInput = command.position;
  const numeratorError = numeratorProblem(positionInput.numerator);
  if (numeratorError) {
    return { ok: false, error: `position.numerator ${numeratorError}`, state };
  }
  const denominatorError = denominatorProblem(positionInput.denominator);
  if (denominatorError) {
    return { ok: false, error: `position.denominator ${denominatorError}`, state };
  }
  const position = makeRational(positionInput.numerator, positionInput.denominator);

  const trackId = command.trackId;
  const placementError = validateHitPlacement(trackId, position, state.document.lengthBeats);
  if (placementError) {
    return { ok: false, error: placementError, state };
  }

  const nextRevision = advanceRevision(state.document.revision);
  if (nextRevision === null) {
    return {
      ok: false,
      error: `revision ${state.document.revision} cannot advance beyond ${MAX_REVISION}`,
      state,
    };
  }

  const existingIndex = state.document.hits.findIndex(
    (hit) => hit.trackId === trackId && rationalEquals(hit.position, position),
  );
  const nextHits =
    existingIndex === -1
      ? sortHits([...state.document.hits, { trackId, position }])
      : sortHits(state.document.hits.filter((_, index) => index !== existingIndex));

  const nextDocument: MusicalDocument = {
    ...state.document,
    revision: nextRevision,
    hits: nextHits,
  };

  return {
    ok: true,
    state: {
      document: nextDocument,
      undoStack: [...state.undoStack, state.document],
      redoStack: [],
    },
  };
}

export function undo(state: EditorState): EditorState {
  const previous = state.undoStack[state.undoStack.length - 1];
  const nextRevision = advanceRevision(state.document.revision);
  if (!previous || nextRevision === null) return state;
  return {
    document: { ...previous, revision: nextRevision },
    undoStack: state.undoStack.slice(0, -1),
    redoStack: [...state.redoStack, state.document],
  };
}

export function redo(state: EditorState): EditorState {
  const next = state.redoStack[state.redoStack.length - 1];
  const nextRevision = advanceRevision(state.document.revision);
  if (!next || nextRevision === null) return state;
  return {
    document: { ...next, revision: nextRevision },
    undoStack: [...state.undoStack, state.document],
    redoStack: state.redoStack.slice(0, -1),
  };
}
