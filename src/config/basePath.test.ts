import { normalizeBasePath } from './basePath';

describe('normalizeBasePath', () => {
  it('treats empty and root as root', () => {
    expect(normalizeBasePath(undefined)).toBe('/');
    expect(normalizeBasePath('')).toBe('/');
    expect(normalizeBasePath('/')).toBe('/');
  });

  it('adds leading and trailing slashes to a subpath', () => {
    expect(normalizeBasePath('drum-machine')).toBe('/drum-machine/');
    expect(normalizeBasePath('/drum-machine/')).toBe('/drum-machine/');
    expect(normalizeBasePath('/a/b')).toBe('/a/b/');
  });

  it('rejects URLs, protocol-relative and unsafe segments', () => {
    expect(() => normalizeBasePath('https://example.com/app')).toThrow();
    expect(() => normalizeBasePath('//example.com/app')).toThrow();
    expect(() => normalizeBasePath('/app?x=1')).toThrow();
    expect(() => normalizeBasePath('/../app')).toThrow();
    expect(() => normalizeBasePath('/a//b')).toThrow();
    expect(() => normalizeBasePath('/a/./b')).toThrow();
    expect(() => normalizeBasePath('/a\\b')).toThrow();
  });
});
