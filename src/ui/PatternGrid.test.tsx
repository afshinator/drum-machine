import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { type MusicalDocument, parseDocument } from '../music/document';
import { serializeDocument } from '../storage/projectPayload';
import type { ProjectStoragePort } from '../storage/projectStoragePort';
import { PatternGrid } from './PatternGrid';
import { tokens } from './styles';

function createStorage(initial: string | null = null) {
  let value = initial;
  let failure: Error | null = null;
  const savedPayloads: string[] = [];
  const storage: ProjectStoragePort = {
    async saveProject(serialized: string) {
      if (failure) throw failure;
      savedPayloads.push(serialized);
      value = serialized;
    },
    async loadProject() {
      return value;
    },
  };
  return {
    storage,
    savedPayloads,
    setFailure(error: Error | null) {
      failure = error;
    },
    get value() {
      return value;
    },
  };
}

function savedDocument(
  hits: readonly { trackId: 'kick' | 'snare'; numerator: number; denominator: number }[],
  revision = 2,
): MusicalDocument {
  const result = parseDocument({
    version: 1,
    revision,
    tempo: { bpm: 120 },
    meter: { beatsPerBar: 4, beatUnit: 4 },
    lengthBeats: { numerator: 4, denominator: 1 },
    hits: hits.map((hit) => ({
      trackId: hit.trackId,
      position: { numerator: hit.numerator, denominator: hit.denominator },
    })),
  });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.document;
}

async function renderGrid(storage: ProjectStoragePort) {
  const utils = await render(<PatternGrid storage={storage} />);
  await waitFor(() => {
    expect(utils.getByTestId('save-button').props.accessibilityState?.disabled).toBe(false);
  });
  return utils;
}

function cellChecked(cell: {
  props: { accessibilityState?: { checked?: boolean }; 'aria-checked'?: boolean };
}): boolean {
  return cell.props.accessibilityState?.checked === true || cell.props['aria-checked'] === true;
}

describe('PatternGrid', () => {
  it('renders a 4-beat grid for the project track roster with disabled undo/redo', async () => {
    const { storage } = createStorage();
    const { getByRole, getAllByRole, getByTestId } = await renderGrid(storage);

    expect(getAllByRole('checkbox')).toHaveLength(8);
    expect(getByRole('checkbox', { name: 'Kick beat 1' })).toBeTruthy();
    expect(getByRole('checkbox', { name: 'Snare beat 4' })).toBeTruthy();

    const undo = getByTestId('undo-button');
    const redo = getByTestId('redo-button');
    expect(undo.props.accessibilityState?.disabled).toBe(true);
    expect(redo.props.accessibilityState?.disabled).toBe(true);
  });

  it('keeps base cell dimensions while active, reflects the projection and style token, and toggles off on a second tap', async () => {
    const { storage } = createStorage();
    const { getByTestId } = await renderGrid(storage);
    const kickBeat1 = getByTestId('cell-kick-0');

    expect(cellChecked(kickBeat1)).toBe(false);
    expect(StyleSheet.flatten(kickBeat1.props.style).backgroundColor).toBe(tokens.color.cell);

    await fireEvent.press(kickBeat1);
    expect(cellChecked(getByTestId('cell-kick-0'))).toBe(true);
    const activeStyle = StyleSheet.flatten(getByTestId('cell-kick-0').props.style);
    expect(activeStyle).toMatchObject({
      width: tokens.sizing.cellSize,
      height: tokens.sizing.cellSize,
      borderRadius: tokens.sizing.cellRadius,
      borderWidth: tokens.sizing.cellBorderWidth,
      borderColor: tokens.color.cellActive,
      backgroundColor: tokens.color.cellActive,
    });
    // Projection only lights the toggled cell.
    expect(cellChecked(getByTestId('cell-kick-1'))).toBe(false);
    expect(cellChecked(getByTestId('cell-snare-0'))).toBe(false);
    expect(getByTestId('undo-button').props.accessibilityState?.disabled).toBe(false);

    await fireEvent.press(getByTestId('cell-kick-0'));
    expect(cellChecked(getByTestId('cell-kick-0'))).toBe(false);
    expect(getByTestId('undo-button').props.accessibilityState?.disabled).toBe(false);
  });

  it('undoes and redoes one hit edit at a time through the grid controls', async () => {
    const { storage } = createStorage();
    const { getByTestId } = await renderGrid(storage);

    await fireEvent.press(getByTestId('cell-kick-0'));
    await fireEvent.press(getByTestId('cell-snare-2'));
    expect(cellChecked(getByTestId('cell-kick-0'))).toBe(true);
    expect(cellChecked(getByTestId('cell-snare-2'))).toBe(true);

    await fireEvent.press(getByTestId('undo-button'));
    expect(cellChecked(getByTestId('cell-snare-2'))).toBe(false);
    expect(cellChecked(getByTestId('cell-kick-0'))).toBe(true);
    expect(getByTestId('redo-button').props.accessibilityState?.disabled).toBe(false);

    await fireEvent.press(getByTestId('undo-button'));
    expect(cellChecked(getByTestId('cell-kick-0'))).toBe(false);
    expect(getByTestId('undo-button').props.accessibilityState?.disabled).toBe(true);

    await fireEvent.press(getByTestId('redo-button'));
    expect(cellChecked(getByTestId('cell-kick-0'))).toBe(true);
    expect(cellChecked(getByTestId('cell-snare-2'))).toBe(false);

    await fireEvent.press(getByTestId('redo-button'));
    expect(cellChecked(getByTestId('cell-kick-0'))).toBe(true);
    expect(cellChecked(getByTestId('cell-snare-2'))).toBe(true);
    expect(getByTestId('redo-button').props.accessibilityState?.disabled).toBe(true);
  });

  it('saves authored musical state only and reopens it with empty undo/redo history', async () => {
    const memory = createStorage();
    const first = await renderGrid(memory.storage);
    await fireEvent.press(first.getByTestId('cell-kick-0'));
    await fireEvent.press(first.getByTestId('cell-snare-2'));
    await fireEvent.press(first.getByTestId('save-button'));
    await waitFor(() => {
      expect(first.getByText('Saved')).toBeTruthy();
    });

    expect(memory.savedPayloads).toHaveLength(1);
    const payload = JSON.parse(memory.savedPayloads[0] ?? '{}') as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual([
      'hits',
      'lengthBeats',
      'meter',
      'revision',
      'tempo',
      'version',
    ]);
    expect(payload.hits).toEqual([
      { trackId: 'kick', position: { numerator: 0, denominator: 1 } },
      { trackId: 'snare', position: { numerator: 2, denominator: 1 } },
    ]);
    expect(payload.revision).toBe(2);

    await first.unmount();
    const reopened = await renderGrid(memory.storage);
    expect(cellChecked(reopened.getByTestId('cell-kick-0'))).toBe(true);
    expect(cellChecked(reopened.getByTestId('cell-snare-2'))).toBe(true);
    expect(reopened.getByTestId('undo-button').props.accessibilityState?.disabled).toBe(true);
    expect(reopened.getByTestId('redo-button').props.accessibilityState?.disabled).toBe(true);
  });

  it('reports save failure while keeping edits editable and prior saved state intact', async () => {
    const initial = serializeDocument(
      savedDocument([{ trackId: 'kick', numerator: 0, denominator: 1 }], 1),
    );
    const memory = createStorage(initial);
    const view = await renderGrid(memory.storage);
    expect(cellChecked(view.getByTestId('cell-kick-0'))).toBe(true);

    await fireEvent.press(view.getByTestId('cell-snare-2'));
    expect(cellChecked(view.getByTestId('cell-snare-2'))).toBe(true);
    memory.setFailure(new Error('quota exceeded'));
    await fireEvent.press(view.getByTestId('save-button'));
    await waitFor(() => {
      expect(view.getByText('Save failed: quota exceeded')).toBeTruthy();
    });

    expect(cellChecked(view.getByTestId('cell-snare-2'))).toBe(true);
    expect(cellChecked(view.getByTestId('cell-kick-0'))).toBe(true);
    await fireEvent.press(view.getByTestId('cell-kick-1'));
    expect(cellChecked(view.getByTestId('cell-kick-1'))).toBe(true);
    expect(memory.value).toBe(initial);

    await view.unmount();
    const reopened = await renderGrid(memory.storage);
    expect(cellChecked(reopened.getByTestId('cell-kick-0'))).toBe(true);
    expect(cellChecked(reopened.getByTestId('cell-snare-2'))).toBe(false);
    expect(cellChecked(reopened.getByTestId('cell-kick-1'))).toBe(false);
    expect(reopened.getByTestId('undo-button').props.accessibilityState?.disabled).toBe(true);
  });

  it('blocks editing while a save is pending so Saved always reflects the persisted document', async () => {
    let resolveSave: () => void = () => {};
    const savePromise = new Promise<void>((resolve) => {
      resolveSave = resolve;
    });
    let saved: string | null = null;
    const storage: ProjectStoragePort = {
      saveProject(serialized) {
        saved = serialized;
        return savePromise;
      },
      loadProject: async () => null,
    };
    const view = await renderGrid(storage);

    await fireEvent.press(view.getByTestId('cell-kick-0'));
    await fireEvent.press(view.getByTestId('save-button'));
    expect(view.getByText('Saving...')).toBeTruthy();
    expect(view.getByTestId('cell-kick-1').props.accessibilityState?.disabled).toBe(true);
    expect(view.getByTestId('undo-button').props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(view.getByTestId('cell-kick-1'));
    expect(cellChecked(view.getByTestId('cell-kick-1'))).toBe(false);
    await fireEvent.press(view.getByTestId('undo-button'));
    expect(cellChecked(view.getByTestId('cell-kick-0'))).toBe(true);

    await act(async () => {
      resolveSave();
      await savePromise;
    });
    await waitFor(() => {
      expect(view.getByText('Saved')).toBeTruthy();
    });
    const payload = JSON.parse(saved ?? '{}') as { hits: unknown };
    expect(payload.hits).toEqual([{ trackId: 'kick', position: { numerator: 0, denominator: 1 } }]);
    await fireEvent.press(view.getByTestId('cell-kick-1'));
    expect(cellChecked(view.getByTestId('cell-kick-1'))).toBe(true);
  });

  it('blocks editing until the initial load settles so a late load cannot overwrite edits', async () => {
    let resolveLoad: (value: string | null) => void = () => {};
    const loadPromise = new Promise<string | null>((resolve) => {
      resolveLoad = resolve;
    });
    const storage: ProjectStoragePort = {
      saveProject: async () => {},
      loadProject: () => loadPromise,
    };
    const view = await render(<PatternGrid storage={storage} />);
    const kickBeat1 = view.getByTestId('cell-kick-0');

    expect(kickBeat1.props.accessibilityState?.disabled).toBe(true);
    expect(view.getByTestId('save-button').props.accessibilityState?.disabled).toBe(true);
    expect(view.getByTestId('undo-button').props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(kickBeat1);
    expect(cellChecked(view.getByTestId('cell-kick-0'))).toBe(false);

    const saved = serializeDocument(
      savedDocument([{ trackId: 'snare', numerator: 2, denominator: 1 }], 3),
    );
    await act(async () => {
      resolveLoad(saved);
      await loadPromise;
    });
    await waitFor(() => {
      expect(view.getByTestId('save-button').props.accessibilityState?.disabled).toBe(false);
    });
    expect(cellChecked(view.getByTestId('cell-snare-2'))).toBe(true);
    expect(cellChecked(view.getByTestId('cell-kick-0'))).toBe(false);
    expect(view.getByTestId('undo-button').props.accessibilityState?.disabled).toBe(true);

    await fireEvent.press(view.getByTestId('cell-kick-0'));
    expect(cellChecked(view.getByTestId('cell-kick-0'))).toBe(true);
    expect(view.getByTestId('undo-button').props.accessibilityState?.disabled).toBe(false);
  });

  it('transitions save status away from Saved after edits, undo and redo', async () => {
    const memory = createStorage();
    const view = await renderGrid(memory.storage);

    await fireEvent.press(view.getByTestId('cell-kick-0'));
    await fireEvent.press(view.getByTestId('save-button'));
    await waitFor(() => {
      expect(view.getByText('Saved')).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId('cell-kick-1'));
    expect(view.getByText('Unsaved changes')).toBeTruthy();
    expect(view.queryByText('Saved')).toBeNull();

    await fireEvent.press(view.getByTestId('save-button'));
    await waitFor(() => {
      expect(view.getByText('Saved')).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId('undo-button'));
    expect(view.getByText('Unsaved changes')).toBeTruthy();
    expect(view.queryByText('Saved')).toBeNull();

    await fireEvent.press(view.getByTestId('redo-button'));
    expect(view.getByText('Unsaved changes')).toBeTruthy();
    expect(view.queryByText('Saved')).toBeNull();

    await fireEvent.press(view.getByTestId('save-button'));
    await waitFor(() => {
      expect(view.getByText('Saved')).toBeTruthy();
    });
  });

  it('blocks ordinary Save after a load failure and recovers only by explicit replacement', async () => {
    const unreadable = '{not valid saved project';
    const memory = createStorage(unreadable);
    const view = await render(<PatternGrid storage={memory.storage} />);
    await waitFor(() => {
      expect(view.getByText(/Load failed:/)).toBeTruthy();
    });

    expect(view.getByTestId('save-button').props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(view.getByTestId('cell-kick-0'));
    expect(cellChecked(view.getByTestId('cell-kick-0'))).toBe(true);
    await fireEvent.press(view.getByTestId('save-button'));
    expect(memory.value).toBe(unreadable);
    expect(memory.savedPayloads).toEqual([]);

    await fireEvent.press(view.getByTestId('recover-button'));
    expect(view.getByTestId('confirm-replace-button')).toBeTruthy();
    expect(memory.savedPayloads).toEqual([]);
    expect(memory.value).toBe(unreadable);
    await fireEvent.press(view.getByTestId('confirm-replace-button'));
    await waitFor(() => {
      expect(view.getByText('Saved')).toBeTruthy();
    });
    expect(memory.savedPayloads).toHaveLength(1);
    expect(memory.value).not.toBe(unreadable);
    expect(JSON.parse(memory.value ?? '{}')).toMatchObject({
      hits: [{ trackId: 'kick', position: { numerator: 0, denominator: 1 } }],
    });
    expect(view.queryByTestId('recover-button')).toBeNull();

    await view.unmount();
    const reopened = await renderGrid(memory.storage);
    expect(cellChecked(reopened.getByTestId('cell-kick-0'))).toBe(true);
    expect(reopened.getByTestId('undo-button').props.accessibilityState?.disabled).toBe(true);
  });

  it('preserves existing data when cancelling replacement of an unreadable project', async () => {
    const unreadable = '{still unreadable saved project';
    const memory = createStorage(unreadable);
    const view = await render(<PatternGrid storage={memory.storage} />);
    await waitFor(() => {
      expect(view.getByText(/Load failed:/)).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId('recover-button'));
    expect(view.getByTestId('replace-confirmation')).toBeTruthy();
    expect(view.queryByTestId('recover-button')).toBeNull();
    await fireEvent.press(view.getByTestId('cancel-replace-button'));
    expect(view.queryByTestId('replace-confirmation')).toBeNull();
    expect(view.getByTestId('recover-button')).toBeTruthy();
    expect(view.getByText(/Load failed:/)).toBeTruthy();
    expect(view.getByTestId('save-button').props.accessibilityState?.disabled).toBe(true);
    expect(memory.value).toBe(unreadable);
    expect(memory.savedPayloads).toEqual([]);
  });

  it('reports a storage load failure and leaves the project editable', async () => {
    const storage: ProjectStoragePort = {
      saveProject: async () => {},
      loadProject: async () => {
        throw new Error('storage unavailable');
      },
    };
    const view = await render(<PatternGrid storage={storage} />);
    await waitFor(() => {
      expect(view.getByText('Load failed: storage unavailable')).toBeTruthy();
    });
    expect(view.getByTestId('save-button').props.accessibilityState?.disabled).toBe(true);

    await fireEvent.press(view.getByTestId('cell-kick-0'));
    expect(cellChecked(view.getByTestId('cell-kick-0'))).toBe(true);
  });
});
