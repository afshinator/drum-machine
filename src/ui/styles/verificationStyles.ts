import { StyleSheet } from 'react-native';
import { tokens } from './tokens';

// T7A verify-only panel styles, kept in the single shared styling area (D118)
// flowing from the shared typed tokens. This enable area is excluded from the
// production bundle; the tokens here are the same ones used by production UI.
export const verificationStyles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: tokens.color.background,
  },
  panel: {
    borderTopWidth: 1,
    borderTopColor: tokens.color.playheadTrack,
    padding: tokens.spacing.screen,
  },
  panelTitle: {
    color: tokens.color.text,
    fontSize: tokens.typography.titleSize,
    fontWeight: tokens.typography.titleWeight,
  },
  row: {
    flexDirection: 'row',
    gap: tokens.spacing.gap + 4,
    marginTop: tokens.spacing.gap,
  },
  actionText: {
    color: tokens.color.cellActive,
    fontSize: tokens.typography.bodySize,
    fontWeight: tokens.typography.bodyWeight,
  },
  faultOnText: {
    color: tokens.color.errorText,
    fontSize: tokens.typography.bodySize,
    fontWeight: tokens.typography.bodyWeight,
  },
  faultOffText: {
    color: tokens.color.controlText,
    fontSize: tokens.typography.bodySize,
    fontWeight: tokens.typography.bodyWeight,
  },
  message: {
    color: tokens.color.errorText,
    fontSize: tokens.typography.bodySize,
    fontWeight: tokens.typography.bodyWeight,
  },
  status: {
    color: tokens.color.mutedText,
    fontSize: tokens.typography.bodySize,
    fontWeight: tokens.typography.bodyWeight,
  },
  serialize: {
    color: tokens.color.cellActive,
    fontSize: tokens.typography.bodySize,
    fontWeight: tokens.typography.bodyWeight,
  },
});
