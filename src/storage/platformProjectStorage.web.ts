import { createIndexedDbProjectStorage } from './indexedDbProjectStorage';
import type { ProjectStoragePort } from './projectStoragePort';

export function createPlatformProjectStorage(): ProjectStoragePort {
  return createIndexedDbProjectStorage();
}
