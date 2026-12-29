import { StyleSheet } from 'react-native';
import { appStyles, tokens } from './index';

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
});
