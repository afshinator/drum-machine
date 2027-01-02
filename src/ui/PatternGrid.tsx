import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { TransportSnapshot } from '../audio/audioBackend';
import { createPlatformTransportEngine } from '../audio/platformTransportEngine';
import type { TransportEngine } from '../audio/transportEngine';
import type { MusicalDocument, TrackId } from '../music/document';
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
import { PatternGridSurface } from './PatternGridSurface';
import { Playhead } from './Playhead';
import { appStyles, patternGridStyles } from './styles';

type PersistenceStatus =
  | { readonly kind: 'loading' }
  | { readonly kind: 'idle' }
  | { readonly kind: 'saving' }
  | { readonly kind: 'saved'; readonly revision: number }
  | { readonly kind: 'error'; readonly message: string };

type PatternGridProps = {
  readonly storage: ProjectStoragePort;
  readonly createTransportEngine?: (getDocument: () => MusicalDocument) => TransportEngine;
  /**
   * Optional committed-document publication observer (T7A verification).
   * Invoked after the published document commits to the transport source, with
   * the source (load vs edit). Absent in the normal app => no behavior change.
   */
  readonly onDocumentPublished?: (document: MusicalDocument, source: 'load' | 'edit') => void;
};

function formatLength(beats: Rational): string {
  if (beats.denominator === 1) return `${beats.numerator} beats`;
  return `${beats.numerator}/${beats.denominator} beats`;
}

export function PatternGrid({
  storage,
  createTransportEngine = createPlatformTransportEngine,
  onDocumentPublished,
}: PatternGridProps) {
  const [editor, setEditor] = useState<EditorState>(() => createEditorState());
  const documentRef = useRef<MusicalDocument>(editor.document);
  documentRef.current = editor.document;
  // Chronological committed editor mirror used to record each edit's resulting
  // document at the command boundary (F3.1), robust to React batching and NOT
  // written during render (avoids speculative-render side effects). Advanced
  // eagerly per applied edit/load; the transport still reads documentRef.current.
  const editorRef = useRef<EditorState>(editor);
  const [transport] = useState<TransportEngine>(() =>
    createTransportEngine(() => documentRef.current),
  );
  const [transportSnapshot, setTransportSnapshot] = useState<TransportSnapshot>(() =>
    transport.getSnapshot(),
  );
  const [loadSettled, setLoadSettled] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [replaceConfirmationOpen, setReplaceConfirmationOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [status, setStatus] = useState<PersistenceStatus>({ kind: 'loading' });

  useEffect(() => {
    const unsubscribe = transport.subscribeTransport(setTransportSnapshot);
    setTransportSnapshot(transport.getSnapshot());
    return () => {
      unsubscribe();
      transport.dispose();
    };
  }, [transport]);

  useEffect(() => {
    let cancelled = false;
    void loadProject(storage).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        if (result.document) {
          const loaded = createEditorState(result.document);
          editorRef.current = loaded;
          onDocumentPublished?.(loaded.document, 'load');
          setEditor(loaded);
        } else {
          // Empty/new project: publish the initial document as a LOAD.
          onDocumentPublished?.(editorRef.current.document, 'load');
        }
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
  }, [storage, onDocumentPublished]);

  const grid = projectGrid(editor.document);
  const interactionBlocked = !loadSettled || saving;
  const undoAvailable = !interactionBlocked && canUndo(editor);
  const redoAvailable = !interactionBlocked && canRedo(editor);
  const saveAvailable = !interactionBlocked && !loadFailed;
  const recoverAvailable = loadSettled && !saving && loadFailed;
  const transportControlsEnabled = loadSettled;
  const playAvailable = transportControlsEnabled && transportSnapshot.state === 'stopped';
  const pauseAvailable = transportControlsEnabled && transportSnapshot.state === 'playing';
  const resumeAvailable = transportControlsEnabled && transportSnapshot.state === 'paused';
  const stopAvailable = transportControlsEnabled && transportSnapshot.state !== 'stopped';
  const transportLateText = [
    transportSnapshot.lateSkippedCount > 0
      ? `${transportSnapshot.lateSkippedCount} late skipped`
      : '',
    transportSnapshot.lateSkippedUnknown ? 'late skipped count unknown' : '',
  ]
    .filter((part) => part !== '')
    .join(' · ');
  const transportStatusText = `${
    transportSnapshot.error
      ? `Audio error: ${transportSnapshot.error}`
      : transportSnapshot.state === 'starting'
        ? 'Starting audio...'
        : transportSnapshot.state === 'playing'
          ? 'Playing'
          : transportSnapshot.state === 'paused'
            ? 'Paused'
            : 'Stopped'
  }${transportLateText ? ` · ${transportLateText}` : ''}`;

  const toggleHit = (trackId: TrackId, position: Rational) => {
    if (!loadSettled || savingRef.current) return;
    const result = applyCommand(editorRef.current, { type: 'toggleHit', trackId, position });
    if (!result.ok) {
      setEditor(editorRef.current);
      return;
    }
    const next = result.state;
    editorRef.current = next;
    onDocumentPublished?.(next.document, 'edit');
    setEditor(next);
  };

  const handleUndo = () => {
    if (!loadSettled || savingRef.current) return;
    const next = undo(editorRef.current);
    editorRef.current = next;
    onDocumentPublished?.(next.document, 'edit');
    setEditor(next);
  };

  const handleRedo = () => {
    if (!loadSettled || savingRef.current) return;
    const next = redo(editorRef.current);
    editorRef.current = next;
    onDocumentPublished?.(next.document, 'edit');
    setEditor(next);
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
      <View style={patternGridStyles.playfield}>
        <PatternGridSurface projection={grid} disabled={interactionBlocked} onToggle={toggleHit} />
        <Playhead transport={transport} document={editor.document} />
      </View>
      <View style={patternGridStyles.controlsRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Play"
          accessibilityState={{ disabled: !playAvailable }}
          disabled={!playAvailable}
          testID="play-button"
          onPress={() => {
            void transport.play();
          }}
          style={
            playAvailable
              ? patternGridStyles.control
              : [patternGridStyles.control, patternGridStyles.controlDisabled]
          }
        >
          <Text style={patternGridStyles.controlLabel}>Play</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Pause"
          accessibilityState={{ disabled: !pauseAvailable }}
          disabled={!pauseAvailable}
          testID="pause-button"
          onPress={() => transport.pause()}
          style={
            pauseAvailable
              ? patternGridStyles.control
              : [patternGridStyles.control, patternGridStyles.controlDisabled]
          }
        >
          <Text style={patternGridStyles.controlLabel}>Pause</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Resume"
          accessibilityState={{ disabled: !resumeAvailable }}
          disabled={!resumeAvailable}
          testID="resume-button"
          onPress={() => {
            void transport.resume();
          }}
          style={
            resumeAvailable
              ? patternGridStyles.control
              : [patternGridStyles.control, patternGridStyles.controlDisabled]
          }
        >
          <Text style={patternGridStyles.controlLabel}>Resume</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Stop"
          accessibilityState={{ disabled: !stopAvailable }}
          disabled={!stopAvailable}
          testID="stop-button"
          onPress={() => transport.stop()}
          style={
            stopAvailable
              ? patternGridStyles.control
              : [patternGridStyles.control, patternGridStyles.controlDisabled]
          }
        >
          <Text style={patternGridStyles.controlLabel}>Stop</Text>
        </Pressable>
      </View>
      <Text
        testID="transport-status"
        style={
          transportSnapshot.error ? patternGridStyles.errorLabel : patternGridStyles.statusLabel
        }
      >
        {transportStatusText}
      </Text>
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
