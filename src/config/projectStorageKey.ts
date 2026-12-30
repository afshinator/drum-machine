import { resolveProjectStorageKey } from './storageConfig';

export const PROJECT_STORAGE_KEY = resolveProjectStorageKey(
  process.env.EXPO_PUBLIC_PROJECT_STORAGE_KEY,
);
