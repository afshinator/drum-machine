import type { SQLiteDatabase } from 'expo-sqlite';
import { PROJECT_STORAGE_KEY } from '../config/projectStorageKey';
import type { ProjectStoragePort } from './projectStoragePort';

export const NATIVE_SQLITE_DATABASE_NAME = 'drum-machine.db';

const CREATE_TABLE_SQL =
  'CREATE TABLE IF NOT EXISTS project_storage (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)';

export type NativeSqliteProjectStorageOptions = {
  readonly key?: string;
  readonly databaseName?: string;
};

function loadSqlite(): typeof import('expo-sqlite') {
  return require('expo-sqlite') as typeof import('expo-sqlite');
}

export function createNativeSqliteProjectStorage(
  options: NativeSqliteProjectStorageOptions = {},
): ProjectStoragePort {
  const key = options.key ?? PROJECT_STORAGE_KEY;
  const databaseName = options.databaseName ?? NATIVE_SQLITE_DATABASE_NAME;
  let databasePromise: Promise<SQLiteDatabase> | null = null;

  const openDatabase = (): Promise<SQLiteDatabase> => {
    if (!databasePromise) {
      const sqlite = loadSqlite();
      databasePromise = sqlite.openDatabaseAsync(databaseName).then(async (database) => {
        await database.execAsync(CREATE_TABLE_SQL);
        return database;
      });
      databasePromise.catch(() => {
        databasePromise = null;
      });
    }
    return databasePromise;
  };

  return {
    async saveProject(serialized) {
      const database = await openDatabase();
      await database.runAsync(
        'INSERT INTO project_storage (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        key,
        serialized,
      );
    },
    async loadProject() {
      const database = await openDatabase();
      const row = await database.getFirstAsync<{ value: string }>(
        'SELECT value FROM project_storage WHERE key = ?',
        key,
      );
      return row?.value ?? null;
    },
  };
}
