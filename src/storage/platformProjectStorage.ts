import { createNativeSqliteProjectStorage } from './nativeSqliteProjectStorage';
import type { ProjectStoragePort } from './projectStoragePort';

export function createPlatformProjectStorage(): ProjectStoragePort {
  return createNativeSqliteProjectStorage();
}
