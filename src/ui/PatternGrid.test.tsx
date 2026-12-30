import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { PatternGrid } from './PatternGrid';
import { tokens } from './styles';

function cellChecked(cell: { props: { accessibilityState?: { checked?: boolean } } }): boolean {
  return cell.props.accessibilityState?.checked === true;
}

describe('PatternGrid', () => {
  it('renders a 4-beat grid for the project track roster with disabled undo/redo', async () => {
    const { getByRole, getAllByRole, getByTestId } = await render(<PatternGrid />);

    expect(getAllByRole('checkbox')).toHaveLength(8);
    expect(getByRole('checkbox', { name: 'Kick beat 1' })).toBeTruthy();
    expect(getByRole('checkbox', { name: 'Snare beat 4' })).toBeTruthy();

    const undo = getByTestId('undo-button');
    const redo = getByTestId('redo-button');
    expect(undo.props.accessibilityState?.disabled).toBe(true);
    expect(redo.props.accessibilityState?.disabled).toBe(true);
  });

  it('keeps base cell dimensions while active, reflects the projection and style token, and toggles off on a second tap', async () => {
    const { getByTestId } = await render(<PatternGrid />);
    const kickBeat1 = getByTestId('cell-kick-0');

    expect(cellChecked(kickBeat1)).toBe(false);
    expect(StyleSheet.flatten(kickBeat1.props.style).backgroundColor).toBe(tokens.color.cell);

    await fireEvent.press(kickBeat1);
    expect(cellChecked(getByTestId('cell-kick-0'))).toBe(true);
    const activeStyle = StyleSheet.flatten(getByTestId('cell-kick-0').props.style);
    expect(activeStyle).toMatchObject({
      width: tokens.sizing.cellSize,
      height: tokens.sizing.cellSize,
      borderRadius: tokens.sizing.cellRadius,
      borderWidth: tokens.sizing.cellBorderWidth,
      borderColor: tokens.color.cellActive,
      backgroundColor: tokens.color.cellActive,
    });
    // Projection only lights the toggled cell.
    expect(cellChecked(getByTestId('cell-kick-1'))).toBe(false);
    expect(cellChecked(getByTestId('cell-snare-0'))).toBe(false);
    expect(getByTestId('undo-button').props.accessibilityState?.disabled).toBe(false);

    await fireEvent.press(getByTestId('cell-kick-0'));
    expect(cellChecked(getByTestId('cell-kick-0'))).toBe(false);
    expect(getByTestId('undo-button').props.accessibilityState?.disabled).toBe(false);
  });

  it('undoes and redoes one hit edit at a time through the grid controls', async () => {
    const { getByTestId } = await render(<PatternGrid />);

    await fireEvent.press(getByTestId('cell-kick-0'));
    await fireEvent.press(getByTestId('cell-snare-2'));
    expect(cellChecked(getByTestId('cell-kick-0'))).toBe(true);
    expect(cellChecked(getByTestId('cell-snare-2'))).toBe(true);

    await fireEvent.press(getByTestId('undo-button'));
    expect(cellChecked(getByTestId('cell-snare-2'))).toBe(false);
    expect(cellChecked(getByTestId('cell-kick-0'))).toBe(true);
    expect(getByTestId('redo-button').props.accessibilityState?.disabled).toBe(false);

    await fireEvent.press(getByTestId('undo-button'));
    expect(cellChecked(getByTestId('cell-kick-0'))).toBe(false);
    expect(getByTestId('undo-button').props.accessibilityState?.disabled).toBe(true);

    await fireEvent.press(getByTestId('redo-button'));
    expect(cellChecked(getByTestId('cell-kick-0'))).toBe(true);
    expect(cellChecked(getByTestId('cell-snare-2'))).toBe(false);

    await fireEvent.press(getByTestId('redo-button'));
    expect(cellChecked(getByTestId('cell-kick-0'))).toBe(true);
    expect(cellChecked(getByTestId('cell-snare-2'))).toBe(true);
    expect(getByTestId('redo-button').props.accessibilityState?.disabled).toBe(true);
  });
});
