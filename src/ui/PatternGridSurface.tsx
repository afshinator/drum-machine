import { Pressable, Text, View } from 'react-native';
import type { TrackId } from '../music/document';
import type { Rational } from '../music/rational';
import type { GridProjection } from '../presentation/projection';
import { patternGridStyles } from './styles';

export type PatternGridSurfaceProps = {
  readonly projection: GridProjection;
  readonly disabled: boolean;
  readonly onToggle: (trackId: TrackId, position: Rational) => void;
};

export function PatternGridSurface({ projection, disabled, onToggle }: PatternGridSurfaceProps) {
  return (
    <View style={patternGridStyles.grid} testID="pattern-grid">
      {projection.tracks.map((track) => (
        <View key={track.trackId} style={patternGridStyles.trackRow}>
          <Text style={patternGridStyles.trackLabel}>{track.name}</Text>
          {track.cells.map((cell) => (
            <Pressable
              key={cell.beatIndex}
              accessibilityRole="checkbox"
              accessibilityLabel={`${track.name} beat ${cell.beatIndex + 1}`}
              accessibilityState={{ disabled }}
              aria-checked={cell.active}
              aria-disabled={disabled}
              disabled={disabled}
              testID={`cell-${track.trackId}-${cell.beatIndex}`}
              onPress={() => onToggle(track.trackId, cell.position)}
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
  );
}
