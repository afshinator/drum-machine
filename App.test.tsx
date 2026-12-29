import { render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import App from './App';
import { tokens } from './src/ui/styles';

describe('App', () => {
  it('renders the scaffold screen using shared tokens', async () => {
    const { getByRole, getByTestId, getByText } = await render(<App />);

    expect(getByRole('header', { name: 'Drum Machine' })).toBeTruthy();
    expect(getByText('Scaffold ready')).toBeTruthy();
    const screenStyle = StyleSheet.flatten(getByTestId('app-screen').props.style);
    expect(screenStyle.backgroundColor).toBe(tokens.color.background);
  });
});
