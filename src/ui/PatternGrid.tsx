import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { TrackId } from '../music/document';
import {
  applyCommand,
  canRedo,
  canUndo,
  createEditorState,
  type EditorState,
  redo,
  undo,
} from '../music/editor';
import type { Rational } from '../music/rational';
import { projectGrid } from '../presentation/projection';
import { loadProject, saveProject } from '../storage/projectPersistence';
import type { ProjectStoragePort } from '../storage/projectStoragePort';
import { appStyles, patternGridStyles } from './styles';

type PersistenceStatus =
  | { readonly kind: 'loading' }
  | { readonly kind: 'idle' }
  | { readonly kind: 'saved' }
  | { readonly kind: 'error'; readonly message: string };

type PatternGridProps = {
  readonly storage: ProjectStoragePort;
};

function formatLength(beats: Rational): string {
  if (beats.denominator === 1) return `${beats.numerator} beats`;
  return `${beats.numerator}/${beats.denominator} beats`;
}

export function PatternGrid({ storage }: PatternGridProps) {
  const [editor, setEditor] = useState<EditorState>(() => createEditorState());
  const [loadSettled, setLoadSettled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<PersistenceStatus>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    void loadProject(storage).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        if (result.document) setEditor(createEditorState(result.document));
        setStatus({ kind: 'idle' });
      } else {
        setStatus({ kind: 'error', message: `Load failed: ${result.error}` });
      }
      setLoadSettled(true);
    });
    return () => {
      cancelled = true;
    };
  }, [storage]);

  const grid = projectGrid(editor.document);
  const undoAvailable = loadSettled && canUndo(editor);
  const redoAvailable = loadSettled && canRedo(editor);
  const saveAvailable = loadSettled && !saving;

  const toggleHit = (trackId: TrackId, position: Rational) => {
    if (!loadSettled) return;
    setEditor((current) => {
      const result = applyCommand(current, { type: 'toggleHit', trackId, position });
      return result.ok ? result.state : current;
    });
  };

  const handleUndo = () => {
    if (!loadSettled) return;
    setEditor((current) => undo(current));
  };

  const handleRedo = () => {
    if (!loadSettled) return;
    setEditor((current) => redo(current));
  };

  const handleSave = async () => {
    if (!saveAvailable) return;
    setSaving(true);
    const result = await saveProject(storage, editor.document);
    setSaving(false);
    if (result.ok) {
      setStatus({ kind: 'saved' });
    } else {
      setStatus({ kind: 'error', message: `Save failed: ${result.error}` });
    }
  };

  const statusText =
    status.kind === 'loading'
      ? 'Loading saved project...'
      : status.kind === 'saved'
        ? 'Saved'
        : status.kind === 'error'
          ? status.message
          : '';

  return (
    <View style={appStyles.screen} testID="pattern-grid-screen">
      <Text accessibilityRole="header" style={appStyles.title}>
        Drum Machine
      </Text>
      <Text style={appStyles.subtitle}>
        {`${grid.meter.beatsPerBar}/${grid.meter.beatUnit} · ${grid.tempoBpm} BPM · ${formatLength(grid.lengthBeats)}`}
      </Text>
      <View style={patternGridStyles.grid} testID="pattern-grid">
        {grid.tracks.map((track) => (
          <View key={track.trackId} style={patternGridStyles.trackRow}>
            <Text style={patternGridStyles.trackLabel}>{track.name}</Text>
            {track.cells.map((cell) => (
              <Pressable
                key={cell.beatIndex}
                accessibilityRole="checkbox"
                accessibilityLabel={`${track.name} beat ${cell.beatIndex + 1}`}
                accessibilityState={{ disabled: !loadSettled }}
                aria-checked={cell.active}
                aria-disabled={!loadSettled}
                disabled={!loadSettled}
                testID={`cell-${track.trackId}-${cell.beatIndex}`}
                onPress={() => toggleHit(track.trackId, cell.position)}
                style={
                  cell.active
                    ? [patternGridStyles.cell, patternGridStyles.cellActive]
                    : patternGridStyles.cell
                }
              />
            ))}
          </View>
        ))}
      </View>
      <View style={patternGridStyles.controlsRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Undo"
          accessibilityState={{ disabled: !undoAvailable }}
          disabled={!undoAvailable}
          testID="undo-button"
          onPress={handleUndo}
          style={
            undoAvailable
              ? patternGridStyles.control
              : [patternGridStyles.control, patternGridStyles.controlDisabled]
          }
        >
          <Text style={patternGridStyles.controlLabel}>Undo</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Redo"
          accessibilityState={{ disabled: !redoAvailable }}
          disabled={!redoAvailable}
          testID="redo-button"
          onPress={handleRedo}
          style={
            redoAvailable
              ? patternGridStyles.control
              : [patternGridStyles.control, patternGridStyles.controlDisabled]
          }
        >
          <Text style={patternGridStyles.controlLabel}>Redo</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Save"
          accessibilityState={{ disabled: !saveAvailable }}
          disabled={!saveAvailable}
          testID="save-button"
          onPress={() => {
            void handleSave();
          }}
          style={
            saveAvailable
              ? patternGridStyles.control
              : [patternGridStyles.control, patternGridStyles.controlDisabled]
          }
        >
          <Text style={patternGridStyles.controlLabel}>Save</Text>
        </Pressable>
      </View>
      <Text
        testID="save-status"
        style={
          status.kind === 'error' ? patternGridStyles.errorLabel : patternGridStyles.statusLabel
        }
      >
        {statusText}
      </Text>
    </View>
  );
}
