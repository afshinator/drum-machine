import { useState } from 'react';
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
import { appStyles, patternGridStyles } from './styles';

function formatLength(beats: Rational): string {
  if (beats.denominator === 1) return `${beats.numerator} beats`;
  return `${beats.numerator}/${beats.denominator} beats`;
}

export function PatternGrid() {
  const [editor, setEditor] = useState<EditorState>(() => createEditorState());
  const grid = projectGrid(editor.document);
  const undoAvailable = canUndo(editor);
  const redoAvailable = canRedo(editor);

  const toggleHit = (trackId: TrackId, position: Rational) => {
    setEditor((current) => {
      const result = applyCommand(current, { type: 'toggleHit', trackId, position });
      return result.ok ? result.state : current;
    });
  };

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
                aria-checked={cell.active}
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
          onPress={() => setEditor((current) => undo(current))}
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
          onPress={() => setEditor((current) => redo(current))}
          style={
            redoAvailable
              ? patternGridStyles.control
              : [patternGridStyles.control, patternGridStyles.controlDisabled]
          }
        >
          <Text style={patternGridStyles.controlLabel}>Redo</Text>
        </Pressable>
      </View>
    </View>
  );
}
