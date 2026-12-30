import { StyleSheet } from 'react-native';
import { appStyles, patternGridStyles, tokens } from './index';

describe('shared styles', () => {
  it('consume shared tokens at their single definition', () => {
    const screen = StyleSheet.flatten(appStyles.screen);
    const title = StyleSheet.flatten(appStyles.title);

    expect(screen).toMatchObject({ backgroundColor: tokens.color.background });
    expect(title).toMatchObject({
      color: tokens.color.text,
      fontSize: tokens.typography.titleSize,
    });
  });

  it('declare pattern grid styles from the shared tokens', () => {
    const cell = StyleSheet.flatten(patternGridStyles.cell);
    const activeCell = StyleSheet.flatten(patternGridStyles.cellActive);
    const control = StyleSheet.flatten(patternGridStyles.control);

    expect(cell).toMatchObject({
      width: tokens.sizing.cellSize,
      height: tokens.sizing.cellSize,
      borderWidth: tokens.sizing.cellBorderWidth,
      borderColor: tokens.color.cellBorder,
      backgroundColor: tokens.color.cell,
    });
    expect(activeCell).toMatchObject({ backgroundColor: tokens.color.cellActive });
    expect(control).toMatchObject({ backgroundColor: tokens.color.control });
    expect(StyleSheet.flatten(patternGridStyles.statusLabel)).toMatchObject({
      color: tokens.color.mutedText,
    });
    expect(StyleSheet.flatten(patternGridStyles.errorLabel)).toMatchObject({
      color: tokens.color.errorText,
    });
    expect(StyleSheet.flatten(patternGridStyles.playheadTrack)).toMatchObject({
      height: tokens.sizing.playheadHeight,
      backgroundColor: tokens.color.playheadTrack,
    });
    expect(StyleSheet.flatten(patternGridStyles.playheadMarker)).toMatchObject({
      width: tokens.sizing.playheadWidth,
      backgroundColor: tokens.color.playheadMarker,
    });
  });
});
