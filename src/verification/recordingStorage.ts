import { createNativeSqliteProjectStorage } from '../storage/nativeSqliteProjectStorage';
import type { ProjectStoragePort } from '../storage/projectStoragePort';

/**
 * Verification-only storage wrapper around the REAL production native SQLite
 * adapter. Isolated to the verification entry point. Supports installing a real
 * SQLite BEFORE-INSERT/UPDATE trigger that rejects the adapter's write at the
 * database level (no mock), then removing it to restore normal saving.
 */

export type StorageCallRecord = {
  readonly kind: 'save' | 'load' | 'faultOn' | 'faultOff';
  readonly at: number;
  readonly ok: boolean;
  readonly detail?: string;
};

const FAULT_TRIGGER_NAME = 't7a_reject_write';

const FAULT_TRIGGER_SQL = `CREATE TRIGGER IF NOT EXISTS ${FAULT_TRIGGER_NAME}
BEFORE INSERT ON project_storage
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 't7a-induced-write-failure');
END`;
const FAULT_TRIGGER_UPDATE_SQL = `CREATE TRIGGER IF NOT EXISTS ${FAULT_TRIGGER_NAME}_update
BEFORE UPDATE OF value ON project_storage
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 't7a-induced-write-failure');
END`;
const DROP_FAULT_SQL = `DROP TRIGGER IF EXISTS ${FAULT_TRIGGER_NAME}; DROP TRIGGER IF EXISTS ${FAULT_TRIGGER_NAME}_update;`;

export type RecordingStorage = ProjectStoragePort & {
  readonly calls: StorageCallRecord[];
  readonly enabled: () => boolean;
  readonly enableFault: () => Promise<string | null>;
  readonly disableFault: () => Promise<string | null>;
};

export function createRecordingStorage(inner: ProjectStoragePort): RecordingStorage {
  const calls: StorageCallRecord[] = [];
  let faultOn = false;
  const record = (kind: StorageCallRecord['kind'], ok: boolean, detail?: string): void => {
    calls.push(
      detail === undefined ? { kind, at: Date.now(), ok } : { kind, at: Date.now(), ok, detail },
    );
  };

  return {
    calls,
    enabled: () => faultOn,
    async saveProject(serialized: string): Promise<void> {
      try {
        await inner.saveProject(serialized);
        record('save', true);
      } catch (error) {
        record('save', false, error instanceof Error ? error.message : String(error));
        throw error;
      }
    },
    async loadProject(): Promise<string | null> {
      try {
        const value = await inner.loadProject();
        record('load', true);
        return value;
      } catch (error) {
        record('load', false, error instanceof Error ? error.message : String(error));
        throw error;
      }
    },
    async enableFault(): Promise<string | null> {
      if (faultOn) return null;
      try {
        const sqlite = (await import('expo-sqlite')) as typeof import('expo-sqlite');
        const db = await sqlite.openDatabaseAsync('drum-machine.db');
        await db.execAsync(FAULT_TRIGGER_SQL);
        await db.execAsync(FAULT_TRIGGER_UPDATE_SQL);
        await db.closeAsync();
        faultOn = true;
        record('faultOn', true);
        return null;
      } catch (error) {
        record('faultOn', false, error instanceof Error ? error.message : String(error));
        return error instanceof Error ? error.message : String(error);
      }
    },
    async disableFault(): Promise<string | null> {
      if (!faultOn) return null;
      try {
        const sqlite = (await import('expo-sqlite')) as typeof import('expo-sqlite');
        const db = await sqlite.openDatabaseAsync('drum-machine.db');
        await db.execAsync(DROP_FAULT_SQL);
        await db.closeAsync();
        faultOn = false;
        record('faultOff', true);
        return null;
      } catch (error) {
        record('faultOff', false, error instanceof Error ? error.message : String(error));
        return error instanceof Error ? error.message : String(error);
      }
    },
  };
}

export function createNativeRecordingStorage(): RecordingStorage {
  return createRecordingStorage(createNativeSqliteProjectStorage());
}
