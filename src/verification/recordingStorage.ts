import { NATIVE_SQLITE_DATABASE_NAME } from '../storage/nativeSqliteProjectStorage';
import type { ProjectStoragePort } from '../storage/projectStoragePort';
import { installFaultTriggersSQL, isFaultActive, removeAnyFaultTriggers } from './faultDatabase';
import { createPayloadRecordingStorage, type PayloadRecordingStorage } from './payloadStorage';
import { type OpenableConnection, withIndependentConnection } from './verificationConnection';

/**
 * Verification-only storage wrapper around the REAL production native SQLite
 * adapter. Isolated to the verification entry point.
 *
 * F4: database initialization happens inside the connection cleanup boundary,
 * the fault/verification connection is independently owned (fresh openDatabase)
 * and uses the production database-name constant, fault status is derived from
 * the database with errors surfaced, and partial installation is recovered.
 * Payload exposure (F3: lastSavedPayload/lastLoadedPayload as live getters) is
 * delegated to the pure payloadStorage module.
 */

export type FaultCallRecord = {
  readonly kind: 'faultOn' | 'faultOff' | 'faultStatus';
  readonly at: number;
  readonly ok: boolean;
  readonly detail?: string;
};

export type RecordingStorage = PayloadRecordingStorage & {
  readonly faultCalls: FaultCallRecord[];
  readonly enabled: () => Promise<boolean>;
  readonly enableFault: () => Promise<string | null>;
  readonly disableFault: () => Promise<string | null>;
};

/** Independently owned verification connection backed by expo-sqlite (device). */
async function openVerificationConnection(): Promise<OpenableConnection> {
  const sqlite = (await import('expo-sqlite')) as typeof import('expo-sqlite');
  const db = (await sqlite.openDatabaseAsync(
    NATIVE_SQLITE_DATABASE_NAME,
  )) as unknown as OpenableConnection;
  return {
    execAsync: (sql: string) => db.execAsync(sql),
    getFirstAsync: <T>(sql: string, ...params: unknown[]) => db.getFirstAsync<T>(sql, ...params),
    closeAsync: () => db.closeAsync(),
    id: 'verification-connection',
  };
}

export function createRecordingStorage(inner: ProjectStoragePort): RecordingStorage {
  const payload = createPayloadRecordingStorage(inner);
  const faultCalls: FaultCallRecord[] = [];
  const recordFault = (kind: FaultCallRecord['kind'], ok: boolean, detail?: string): void => {
    faultCalls.push(
      detail === undefined ? { kind, at: Date.now(), ok } : { kind, at: Date.now(), ok, detail },
    );
  };

  return {
    calls: payload.calls,
    get lastSavedPayload(): string | null {
      return payload.lastSavedPayload;
    },
    get lastLoadedPayload(): string | null {
      return payload.lastLoadedPayload;
    },
    saveProject: payload.saveProject.bind(payload),
    loadProject: payload.loadProject.bind(payload),
    faultCalls,
    async enabled(): Promise<boolean> {
      try {
        const active = await withIndependentConnection(
          openVerificationConnection,
          async (db) => (await isFaultActive(db)) === true,
        );
        recordFault('faultStatus', true);
        return active;
      } catch (error) {
        recordFault('faultStatus', false, error instanceof Error ? error.message : String(error));
        return false;
      }
    },
    async enableFault(): Promise<string | null> {
      try {
        await withIndependentConnection(openVerificationConnection, async (db) => {
          // Recover any partial install first, then install both triggers (F4).
          await removeAnyFaultTriggers(db);
          await db.execAsync(installFaultTriggersSQL());
        });
        recordFault('faultOn', true);
        return null;
      } catch (error) {
        recordFault('faultOn', false, error instanceof Error ? error.message : String(error));
        return error instanceof Error ? error.message : String(error);
      }
    },
    async disableFault(): Promise<string | null> {
      try {
        await withIndependentConnection(openVerificationConnection, async (db) =>
          removeAnyFaultTriggers(db),
        );
        recordFault('faultOff', true);
        return null;
      } catch (error) {
        recordFault('faultOff', false, error instanceof Error ? error.message : String(error));
        return error instanceof Error ? error.message : String(error);
      }
    },
  };
}

export function createNativeRecordingStorage(): RecordingStorage {
  // Lazy require so the generic wrapper stays importable without the native
  // module in the node jest environment.
  return createRecordingStorage(createNativeSqliteAdapter());
}

function createNativeSqliteAdapter(): ProjectStoragePort {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mod =
    require('../storage/nativeSqliteProjectStorage') as typeof import('../storage/nativeSqliteProjectStorage');
  return mod.createNativeSqliteProjectStorage();
}
