import { StyleSheet } from 'react-native';
import { tokens } from './tokens';

export const appStyles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: tokens.spacing.gap,
    padding: tokens.spacing.screen,
    backgroundColor: tokens.color.background,
  },
  title: {
    color: tokens.color.text,
    fontSize: tokens.typography.titleSize,
    fontWeight: tokens.typography.titleWeight,
  },
  subtitle: {
    color: tokens.color.mutedText,
    fontSize: tokens.typography.bodySize,
    fontWeight: tokens.typography.bodyWeight,
  },
});
