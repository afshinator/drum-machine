export const DEFAULT_PROJECT_STORAGE_KEY = 'drum-machine.project.v1';

const STORAGE_KEY_PATTERN = /^[A-Za-z0-9._:-]+$/;

export function resolveProjectStorageKey(raw: string | undefined): string {
  if (raw === undefined || raw === '') return DEFAULT_PROJECT_STORAGE_KEY;
  if (raw !== raw.trim()) {
    throw new Error(
      `EXPO_PUBLIC_PROJECT_STORAGE_KEY must not contain leading or trailing whitespace: ${raw}`,
    );
  }
  if (!STORAGE_KEY_PATTERN.test(raw)) {
    throw new Error(
      `EXPO_PUBLIC_PROJECT_STORAGE_KEY supports only letters, digits, ".", "_", ":" and "-": ${raw}`,
    );
  }
  return raw;
}
