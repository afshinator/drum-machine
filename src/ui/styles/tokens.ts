export const tokens = {
  color: {
    background: '#111111',
    text: '#f5f5f5',
    mutedText: '#a0a0a0',
    cell: '#222222',
    cellActive: '#4f8cff',
    cellBorder: '#3a3a3a',
    control: '#2b2b2b',
    controlText: '#f5f5f5',
    errorText: '#ff6b6b',
  },
  typography: {
    titleSize: 32,
    titleWeight: '700',
    bodySize: 16,
    bodyWeight: '400',
  },
  spacing: {
    screen: 24,
    gap: 8,
  },
  sizing: {
    cellSize: 48,
    cellRadius: 8,
    cellBorderWidth: 1,
    trackLabelWidth: 64,
    controlRadius: 8,
    controlPaddingHorizontal: 16,
    controlPaddingVertical: 8,
  },
  opacity: {
    disabled: 0.4,
  },
} as const;
