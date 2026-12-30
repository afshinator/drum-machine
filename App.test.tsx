import { render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import App from './App';
import { tokens } from './src/ui/styles';

describe('App', () => {
  it('renders the pattern grid screen using shared tokens', async () => {
    const { getAllByRole, getByRole, getByTestId, getByText } = await render(<App />);

    expect(getByRole('header', { name: 'Drum Machine' })).toBeTruthy();
    expect(getByText('4/4 · 120 BPM · 4 beats')).toBeTruthy();
    expect(getAllByRole('checkbox')).toHaveLength(8);
    expect(getAllByRole('button')).toHaveLength(2);
    const screenStyle = StyleSheet.flatten(getByTestId('pattern-grid-screen').props.style);
    expect(screenStyle.backgroundColor).toBe(tokens.color.background);
  });
});
