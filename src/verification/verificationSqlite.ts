import type { OpenableConnection } from './verificationConnection';

/**
 * Independence of the verification SQLite connection (F4.1).
 *
 * `openVerificationConnection` opens a fresh database and ALWAYS requests
 * `{ useNewConnection: true }` (Expo SDK 58 defaults this to false, which would
 * reuse the storage adapter's connection and defeat fault isolation). The open
 * call is injected so tests can assert the exact native-open arguments through
 * a mock. The database name defaults to the production constant value
 * ('drum-machine.db'); kept local (no expo import) so it is testable in node.
 */
export type OpenNative = (
  databaseName: string,
  options?: { useNewConnection?: boolean },
  directory?: string,
) => Promise<unknown>;

const VERIFICATION_DB_NAME = 'drum-machine.db';

export async function openVerificationConnection(
  openNative: OpenNative = defaultOpenNative,
  databaseName: string = VERIFICATION_DB_NAME,
): Promise<OpenableConnection> {
  const db = (await openNative(databaseName, {
    useNewConnection: true,
  })) as {
    execAsync(sql: string): Promise<void>;
    getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null>;
    closeAsync(): Promise<void>;
  };
  return {
    execAsync: (sql: string) => db.execAsync(sql),
    getFirstAsync: <T>(sql: string, ...params: unknown[]) => db.getFirstAsync<T>(sql, ...params),
    closeAsync: () => db.closeAsync(),
    id: 'verification-connection',
  };
}

async function defaultOpenNative(
  databaseName: string,
  options?: { useNewConnection?: boolean },
): Promise<unknown> {
  const sqlite = (await import('expo-sqlite')) as typeof import('expo-sqlite');
  return sqlite.openDatabaseAsync(databaseName, options);
}
