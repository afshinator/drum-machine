import { StyleSheet } from 'react-native';
import { tokens } from './tokens';

export const patternGridStyles = StyleSheet.create({
  grid: {
    gap: tokens.spacing.gap,
  },
  playfield: {
    alignSelf: 'stretch',
    gap: tokens.spacing.gap,
  },
  playheadTrack: {
    alignSelf: 'stretch',
    height: tokens.sizing.playheadHeight,
    borderRadius: tokens.sizing.playheadRadius,
    backgroundColor: tokens.color.playheadTrack,
    overflow: 'hidden',
  },
  playheadMarker: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: tokens.sizing.playheadWidth,
    backgroundColor: tokens.color.playheadMarker,
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.spacing.gap,
  },
  trackLabel: {
    width: tokens.sizing.trackLabelWidth,
    color: tokens.color.text,
    fontSize: tokens.typography.bodySize,
    fontWeight: tokens.typography.bodyWeight,
  },
  cell: {
    width: tokens.sizing.cellSize,
    height: tokens.sizing.cellSize,
    borderRadius: tokens.sizing.cellRadius,
    borderWidth: tokens.sizing.cellBorderWidth,
    borderColor: tokens.color.cellBorder,
    backgroundColor: tokens.color.cell,
  },
  cellActive: {
    borderColor: tokens.color.cellActive,
    backgroundColor: tokens.color.cellActive,
  },
  controlsRow: {
    flexDirection: 'row',
    gap: tokens.spacing.gap,
  },
  control: {
    paddingHorizontal: tokens.sizing.controlPaddingHorizontal,
    paddingVertical: tokens.sizing.controlPaddingVertical,
    borderRadius: tokens.sizing.controlRadius,
    backgroundColor: tokens.color.control,
  },
  controlDisabled: {
    opacity: tokens.opacity.disabled,
  },
  controlLabel: {
    color: tokens.color.controlText,
    fontSize: tokens.typography.bodySize,
    fontWeight: tokens.typography.bodyWeight,
  },
  statusLabel: {
    color: tokens.color.mutedText,
    fontSize: tokens.typography.bodySize,
    fontWeight: tokens.typography.bodyWeight,
  },
  errorLabel: {
    color: tokens.color.errorText,
    fontSize: tokens.typography.bodySize,
    fontWeight: tokens.typography.bodyWeight,
  },
});
