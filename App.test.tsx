import { render } from '@testing-library/react-native';
import App from './App';

describe('App', () => {
  it('renders the minimal scaffold screen with shared styles', async () => {
    const { getByRole, getByText } = await render(<App />);

    expect(getByRole('header', { name: 'Drum Machine' })).toBeTruthy();
    expect(getByText('Scaffold ready')).toBeTruthy();
  });
});
