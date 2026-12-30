import { DEFAULT_PROJECT_STORAGE_KEY, resolveProjectStorageKey } from './storageConfig';

describe('project storage key config', () => {
  it('defaults to a host/path-agnostic key', () => {
    expect(resolveProjectStorageKey(undefined)).toBe(DEFAULT_PROJECT_STORAGE_KEY);
    expect(resolveProjectStorageKey('')).toBe(DEFAULT_PROJECT_STORAGE_KEY);
    expect(DEFAULT_PROJECT_STORAGE_KEY).toBe('drum-machine.project.v1');
    expect(DEFAULT_PROJECT_STORAGE_KEY).not.toContain('/');
    expect(DEFAULT_PROJECT_STORAGE_KEY).not.toContain('http');
  });

  it('accepts externally supplied keys', () => {
    expect(resolveProjectStorageKey('custom.project:v2')).toBe('custom.project:v2');
  });

  it.each([' key', 'key ', 'a/b', 'http://example.com', 'a b', 'a?b'])(
    'rejects invalid key %j',
    (key) => {
      expect(() => resolveProjectStorageKey(key)).toThrow(/EXPO_PUBLIC_PROJECT_STORAGE_KEY/);
    },
  );
});
