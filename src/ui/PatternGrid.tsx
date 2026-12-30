import { useEffect, useRef, useState } from 'react';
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
  | { readonly kind: 'saving' }
  | { readonly kind: 'saved'; readonly revision: number }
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
  const [loadFailed, setLoadFailed] = useState(false);
  const [replaceConfirmationOpen, setReplaceConfirmationOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [status, setStatus] = useState<PersistenceStatus>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    void loadProject(storage).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        if (result.document) setEditor(createEditorState(result.document));
        setLoadFailed(false);
        setReplaceConfirmationOpen(false);
        setStatus({ kind: 'idle' });
      } else {
        setLoadFailed(true);
        setStatus({ kind: 'error', message: `Load failed: ${result.error}` });
      }
      setLoadSettled(true);
    });
    return () => {
      cancelled = true;
    };
  }, [storage]);

  const grid = projectGrid(editor.document);
  const interactionBlocked = !loadSettled || saving;
  const undoAvailable = !interactionBlocked && canUndo(editor);
  const redoAvailable = !interactionBlocked && canRedo(editor);
  const saveAvailable = !interactionBlocked && !loadFailed;
  const recoverAvailable = loadSettled && !saving && loadFailed;

  const toggleHit = (trackId: TrackId, position: Rational) => {
    if (!loadSettled || savingRef.current) return;
    setEditor((current) => {
      const result = applyCommand(current, { type: 'toggleHit', trackId, position });
      return result.ok ? result.state : current;
    });
  };

  const handleUndo = () => {
    if (!loadSettled || savingRef.current) return;
    setEditor((current) => undo(current));
  };

  const handleRedo = () => {
    if (!loadSettled || savingRef.current) return;
    setEditor((current) => redo(current));
  };

  const runSave = async (allowOverwrite: boolean) => {
    if (!loadSettled || savingRef.current) return;
    if (loadFailed && !allowOverwrite) return;
    savingRef.current = true;
    setSaving(true);
    setStatus({ kind: 'saving' });
    const savedRevision = editor.document.revision;
    const result = await saveProject(storage, editor.document);
    savingRef.current = false;
    setSaving(false);
    if (result.ok) {
      setLoadFailed(false);
      setStatus({ kind: 'saved', revision: savedRevision });
    } else {
      setStatus({ kind: 'error', message: `Save failed: ${result.error}` });
    }
  };

  const statusText =
    status.kind === 'loading'
      ? 'Loading saved project...'
      : status.kind === 'saving'
        ? 'Saving...'
        : status.kind === 'saved'
          ? editor.document.revision === status.revision
            ? 'Saved'
            : 'Unsaved changes'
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
                accessibilityState={{ disabled: interactionBlocked }}
                aria-checked={cell.active}
                aria-disabled={interactionBlocked}
                disabled={interactionBlocked}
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
            void runSave(false);
          }}
          style={
            saveAvailable
              ? patternGridStyles.control
              : [patternGridStyles.control, patternGridStyles.controlDisabled]
          }
        >
          <Text style={patternGridStyles.controlLabel}>Save</Text>
        </Pressable>
        {loadFailed && !replaceConfirmationOpen ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Replace saved project"
            accessibilityState={{ disabled: !recoverAvailable }}
            disabled={!recoverAvailable}
            testID="recover-button"
            onPress={() => setReplaceConfirmationOpen(true)}
            style={
              recoverAvailable
                ? patternGridStyles.control
                : [patternGridStyles.control, patternGridStyles.controlDisabled]
            }
          >
            <Text style={patternGridStyles.controlLabel}>Replace saved project</Text>
          </Pressable>
        ) : null}
      </View>
      {loadFailed && replaceConfirmationOpen ? (
        <View style={patternGridStyles.grid} testID="replace-confirmation">
          <Text style={patternGridStyles.errorLabel}>
            Replace the unreadable saved project? This cannot be undone.
          </Text>
          <View style={patternGridStyles.controlsRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Confirm replace"
              accessibilityState={{ disabled: !recoverAvailable }}
              disabled={!recoverAvailable}
              testID="confirm-replace-button"
              onPress={() => {
                setReplaceConfirmationOpen(false);
                void runSave(true);
              }}
              style={
                recoverAvailable
                  ? patternGridStyles.control
                  : [patternGridStyles.control, patternGridStyles.controlDisabled]
              }
            >
              <Text style={patternGridStyles.controlLabel}>Confirm replace</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel replace"
              accessibilityState={{ disabled: saving }}
              disabled={saving}
              testID="cancel-replace-button"
              onPress={() => setReplaceConfirmationOpen(false)}
              style={
                saving
                  ? [patternGridStyles.control, patternGridStyles.controlDisabled]
                  : patternGridStyles.control
              }
            >
              <Text style={patternGridStyles.controlLabel}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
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
