export function normalizeBasePath(raw: string | undefined): string {
  const value = (raw ?? '').trim();
  if (value === '' || value === '/') return '/';
  if (value.includes('://') || value.includes('?') || value.includes('#')) {
    throw new Error(`EXPO_BASE_PATH must be a path, not a URL: ${raw}`);
  }
  if (value.split('/').includes('..')) {
    throw new Error(`EXPO_BASE_PATH must not contain '..': ${raw}`);
  }
  const withLeading = value.startsWith('/') ? value : `/${value}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}
