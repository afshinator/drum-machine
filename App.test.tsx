import { render, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import App from './App';
import type { ProjectStoragePort } from './src/storage/projectStoragePort';
import { tokens } from './src/ui/styles';

function emptyStorage(): ProjectStoragePort {
  return {
    saveProject: async () => {},
    loadProject: async () => null,
  };
}

describe('App', () => {
  it('renders the pattern grid screen using shared tokens', async () => {
    const { getAllByRole, getByRole, getByTestId, getByText } = await render(
      <App storage={emptyStorage()} />,
    );

    await waitFor(() => {
      expect(getByTestId('save-button').props.accessibilityState?.disabled).toBe(false);
    });

    expect(getByRole('header', { name: 'Drum Machine' })).toBeTruthy();
    expect(getByText('4/4 · 120 BPM · 4 beats')).toBeTruthy();
    expect(getAllByRole('checkbox')).toHaveLength(8);
    expect(getAllByRole('button')).toHaveLength(3);
    const screenStyle = StyleSheet.flatten(getByTestId('pattern-grid-screen').props.style);
    expect(screenStyle.backgroundColor).toBe(tokens.color.background);
  });
});
