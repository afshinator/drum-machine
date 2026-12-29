const SEGMENT = /^[A-Za-z0-9._~-]+$/;

export function normalizeBasePath(raw: string | undefined): string {
  const value = raw ?? '';
  if (value === '' || value === '/') return '/';
  if (value !== value.trim()) {
    throw new Error(`EXPO_BASE_PATH must not contain leading or trailing whitespace: ${raw}`);
  }
  if (value.includes('//')) {
    throw new Error(`EXPO_BASE_PATH must not contain empty path segments: ${raw}`);
  }
  if (!/^\/?[A-Za-z0-9._~/-]*\/?$/.test(value)) {
    throw new Error(
      `EXPO_BASE_PATH supports only plain URL-safe path segments (letters, digits, "._~-" and single "/" separators), no percent-encoding, query, fragment or backslashes: ${raw}`,
    );
  }
  const withoutTrailing = value.endsWith('/') ? value.slice(0, -1) : value;
  const trimmedLeading = withoutTrailing.startsWith('/')
    ? withoutTrailing.slice(1)
    : withoutTrailing;
  if (trimmedLeading === '') return '/';
  const segments = trimmedLeading.split('/');
  for (const segment of segments) {
    if (!SEGMENT.test(segment) || segment === '.' || segment === '..') {
      throw new Error(`EXPO_BASE_PATH has an unsupported path segment: ${raw}`);
    }
  }
  return `/${trimmedLeading}/`;
}
