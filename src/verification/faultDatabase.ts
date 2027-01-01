/**
 * Real SQLite trigger fault-injection used by the T7A verification storage.
 *
 * Shared implementation (F4): the device path drives it via expo-sqlite's
 * SQLiteDatabase; the test path drives it via Node's node:sqlite DatabaseSync.
 * Fault STATUS is derived from the actual database (sqlite_master), not a local
 * boolean, and cleanup is reliable across process restarts and partial
 * installation.
 */

export const FAULT_TRIGGER_NAME = 't7a_reject_write';
export const FAULT_TRIGGER_UPDATE_NAME = `${FAULT_TRIGGER_NAME}_update`;
export const FAULT_TABLE = 'project_storage';

export type FaultSqlLike = {
  execAsync(sql: string): Promise<void>;
  getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null>;
};

export const CREATE_TABLE_SQL =
  'CREATE TABLE IF NOT EXISTS project_storage (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)';

export function installFaultTriggersSQL(): string {
  return (
    `CREATE TRIGGER IF NOT EXISTS ${FAULT_TRIGGER_NAME} ` +
    `BEFORE INSERT ON ${FAULT_TABLE} FOR EACH ROW BEGIN ` +
    `SELECT RAISE(ABORT, 't7a-induced-write-failure'); END; ` +
    `CREATE TRIGGER IF NOT EXISTS ${FAULT_TRIGGER_UPDATE_NAME} ` +
    `BEFORE UPDATE OF value ON ${FAULT_TABLE} FOR EACH ROW BEGIN ` +
    `SELECT RAISE(ABORT, 't7a-induced-write-failure'); END;`
  );
}

export function dropFaultTriggersSQL(): string {
  return `DROP TRIGGER IF EXISTS ${FAULT_TRIGGER_NAME}; DROP TRIGGER IF EXISTS ${FAULT_TRIGGER_UPDATE_NAME};`;
}

export async function isFaultActive(db: FaultSqlLike): Promise<boolean> {
  const row = await db.getFirstAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type='trigger' AND name IN (?, ?)",
    FAULT_TRIGGER_NAME,
    FAULT_TRIGGER_UPDATE_NAME,
  );
  return row !== null;
}

/**
 * Drop any fault triggers present. Safe to call on startup so a process restart
 * mid-fault (or a partial installation of only one trigger) never leaves the
 * project database blocked on launch (F4).
 */
export async function removeAnyFaultTriggers(db: FaultSqlLike): Promise<void> {
  await db.execAsync(dropFaultTriggersSQL());
}
