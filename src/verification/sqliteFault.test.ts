import type { SQLInputValue } from 'node:sqlite';
import { DatabaseSync } from 'node:sqlite';
import {
  CREATE_TABLE_SQL,
  FAULT_TRIGGER_NAME,
  FAULT_TRIGGER_UPDATE_NAME,
  type FaultSqlLike,
  installFaultTriggersSQL,
  isFaultActive,
  removeAnyFaultTriggers,
} from './faultDatabase';

/**
 * Tests the SHARED fault-injection implementation (faultDatabase.ts) that the
 * device recordingStorage wrapper actually uses — not duplicated SQL. Uses
 * Node's real SQLite (same SQL engine family as expo-sqlite) through a small
 * adapter implementing the FaultSqlLike seam.
 */

function sqliteAdapter(
  db: DatabaseSync,
): FaultSqlLike & { run(sql: string, ...p: SQLInputValue[]): unknown } {
  return {
    async execAsync(sql: string) {
      // execAsync accepts multiple semicolon-separated statements.
      db.exec(sql);
    },
    async getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null> {
      const stmt = db.prepare(sql);
      const row = stmt.get(...(params as SQLInputValue[])) as T | null | undefined;
      return row ?? null;
    },
    run(sql: string, ...params: SQLInputValue[]): unknown {
      return db.prepare(sql).run(...params);
    },
  };
}

describe('shared SQLite fault implementation (T7A F4)', () => {
  it('installs triggers, derives fault status from the database, and rejects writes', async () => {
    const db = new DatabaseSync(':memory:');
    const sql = sqliteAdapter(db);
    db.exec(CREATE_TABLE_SQL);
    db.prepare('INSERT INTO project_storage (key, value) VALUES (?, ?)').run('k', 'committed');

    expect(await isFaultActive(sql)).toBe(false);
    await sql.execAsync(installFaultTriggersSQL());
    expect(await isFaultActive(sql)).toBe(true);

    // Production-adapter upsert is rejected at the DB level.
    expect(() =>
      db
        .prepare(
          'INSERT INTO project_storage (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        )
        .run('k', 'new'),
    ).toThrow(/t7a-induced-write-failure/);

    // Prior committed state intact after the failed write.
    expect(db.prepare('SELECT value FROM project_storage WHERE key = ?').get('k')).toEqual({
      value: 'committed',
    });
  });

  it('derive status from the actual database and recovers from partial installation', async () => {
    const db = new DatabaseSync(':memory:');
    const sql = sqliteAdapter(db);
    db.exec(CREATE_TABLE_SQL);

    // Simulate a PARTIAL installation (only the INSERT trigger survived a
    // crash) — fault status must still be derived from the DB, not a flag.
    db.exec(
      `CREATE TRIGGER IF NOT EXISTS ${FAULT_TRIGGER_NAME} BEFORE INSERT ON project_storage FOR EACH ROW BEGIN SELECT RAISE(ABORT, 't7a-induced-write-failure'); END`,
    );
    expect(await isFaultActive(sql)).toBe(true);

    // removeAnyFaultTriggers cleans both names, including the partially-present one.
    await removeAnyFaultTriggers(sql);
    expect(await isFaultActive(sql)).toBe(false);
    const left = db
      .prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND name IN (?, ?)")
      .all(FAULT_TRIGGER_NAME, FAULT_TRIGGER_UPDATE_NAME);
    expect(left).toEqual([]);
  });

  it('contains both trigger names so a full install rejects both insert and update', async () => {
    const db = new DatabaseSync(':memory:');
    const sql = sqliteAdapter(db);
    db.exec(CREATE_TABLE_SQL);
    db.prepare('INSERT INTO project_storage (key, value) VALUES (?, ?)').run('k', 'committed');
    await sql.execAsync(installFaultTriggersSQL());
    const names = db
      .prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND name IN (?, ?)")
      .all(FAULT_TRIGGER_NAME, FAULT_TRIGGER_UPDATE_NAME)
      .map((r) => (r as { name: string }).name)
      .sort();
    expect(names).toEqual([FAULT_TRIGGER_NAME, FAULT_TRIGGER_UPDATE_NAME].sort());
  });
});
