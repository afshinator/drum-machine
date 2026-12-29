import { normalizeBasePath } from './basePath';

describe('normalizeBasePath', () => {
  it('treats empty and root as root', () => {
    expect(normalizeBasePath(undefined)).toBe('/');
    expect(normalizeBasePath('')).toBe('/');
    expect(normalizeBasePath('/')).toBe('/');
  });

  it('normalizes a single optional leading/trailing slash on valid segments', () => {
    expect(normalizeBasePath('drum-machine')).toBe('/drum-machine/');
    expect(normalizeBasePath('/drum-machine/')).toBe('/drum-machine/');
    expect(normalizeBasePath('/a/b')).toBe('/a/b/');
    expect(normalizeBasePath('/a.b/c_d-e~f/')).toBe('/a.b/c_d-e~f/');
  });

  it.each([
    '//',
    '///',
    '/a//',
    '//evil.example/app',
    'https://example.com/app',
    '/app?x=1',
    '/app#frag',
    '/../app',
    '/a/./b',
    '/.',
    '/..',
    '/%2e%2e/app',
    '/a%2Fb',
    '/a%20b',
    '/a%',
    '/a\\b',
    ' /a',
    '/a ',
    '/a\nb',
  ])('rejects unsupported path %j', (value) => {
    expect(() => normalizeBasePath(value)).toThrow();
  });
});
