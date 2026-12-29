export function normalizeBasePath(raw: string | undefined): string {
  const value = (raw ?? '').trim();
  if (value === '' || value === '/') return '/';
  if (value.includes('://') || value.includes('?') || value.includes('#')) {
    throw new Error(`EXPO_BASE_PATH must be a path, not a URL: ${raw}`);
  }
  if (value.includes('\\')) {
    throw new Error(`EXPO_BASE_PATH must not contain backslashes: ${raw}`);
  }
  const withLeading = value.startsWith('/') ? value : `/${value}`;
  const withoutTrailing = withLeading.replace(/\/+$/, '');
  if (withoutTrailing === '') return '/';
  const segments = withoutTrailing.split('/').slice(1);
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') {
      throw new Error(`EXPO_BASE_PATH has an invalid segment: ${raw}`);
    }
  }
  return `${withoutTrailing}/`;
}
