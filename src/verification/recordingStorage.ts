import { createNativeSqliteProjectStorage } from '../storage/nativeSqliteProjectStorage';
import type { ProjectStoragePort } from '../storage/projectStoragePort';
import {
  CREATE_TABLE_SQL,
  type FaultSqlLike,
  installFaultTriggersSQL,
  isFaultActive,
  removeAnyFaultTriggers,
} from './faultDatabase';

/**
 * Verification-only storage wrapper around the REAL production native SQLite
 * adapter. Isolated to the verification entry point. Supports installing a real
 * SQLite BEFORE-INSERT/UPDATE trigger that rejects the adapter's write at the
 * database level (no mock), then removing it to restore normal saving.
 *
 * F4: fault status is derived from the actual database (sqlite_master), partial
 * installation is always cleaned up, and any connection opened is closed even
 * when SQL throws. On creation we clear any leftover fault triggers so a process
 * restart mid-fault never blocks the next launch.
 */

export type StorageCallRecord = {
  readonly kind: 'save' | 'load' | 'faultOn' | 'faultOff';
  readonly at: number;
  readonly ok: boolean;
  readonly detail?: string;
};

export type RecordingStorage = ProjectStoragePort & {
  readonly calls: StorageCallRecord[];
  readonly lastSavedPayload: string | null;
  readonly lastLoadedPayload: string | null;
  readonly enabled: () => Promise<boolean>;
  readonly enableFault: () => Promise<string | null>;
  readonly disableFault: () => Promise<string | null>;
};

type DatabaseHandle = {
  execAsync(sql: string): Promise<void>;
  getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null>;
  closeAsync(): Promise<void>;
};

async function openHandle(): Promise<DatabaseHandle> {
  const sqlite = (await import('expo-sqlite')) as typeof import('expo-sqlite');
  const db = (await sqlite.openDatabaseAsync('drum-machine.db')) as unknown as DatabaseHandle;
  await db.execAsync(CREATE_TABLE_SQL);
  return db;
}

async function withHandle<T>(op: (db: FaultSqlLike & DatabaseHandle) => Promise<T>): Promise<T> {
  const db = await openHandle();
  try {
    return await op(db);
  } finally {
    await db.closeAsync();
  }
}

export function createRecordingStorage(inner: ProjectStoragePort): RecordingStorage {
  const calls: StorageCallRecord[] = [];
  let lastSavedPayload: string | null = null;
  let lastLoadedPayload: string | null = null;
  const record = (kind: StorageCallRecord['kind'], ok: boolean, detail?: string): void => {
    calls.push(
      detail === undefined ? { kind, at: Date.now(), ok } : { kind, at: Date.now(), ok, detail },
    );
  };

  return {
    calls,
    lastSavedPayload,
    lastLoadedPayload,
    async enabled() {
      return withHandle(async (db) => (await isFaultActive(db)) === true);
    },
    async saveProject(serialized: string): Promise<void> {
      try {
        await inner.saveProject(serialized);
        lastSavedPayload = serialized;
        record('save', true);
      } catch (error) {
        record('save', false, error instanceof Error ? error.message : String(error));
        throw error;
      }
    },
    async loadProject(): Promise<string | null> {
      try {
        const value = await inner.loadProject();
        lastLoadedPayload = value;
        record('load', true);
        return value;
      } catch (error) {
        record('load', false, error instanceof Error ? error.message : String(error));
        throw error;
      }
    },
    async enableFault(): Promise<string | null> {
      try {
        await withHandle(async (db) => db.execAsync(installFaultTriggersSQL()));
        record('faultOn', true);
        return null;
      } catch (error) {
        record('faultOn', false, error instanceof Error ? error.message : String(error));
        return error instanceof Error ? error.message : String(error);
      }
    },
    async disableFault(): Promise<string | null> {
      try {
        await withHandle(async (db) => removeAnyFaultTriggers(db));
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
