import { DatabaseSync } from 'node:sqlite';
import { type OpenableConnection, withIndependentConnection } from './verificationConnection';

/**
 * Tests the shared verification connection lifecycle (F4), driven by Node's real
 * SQLite. Verifies initialization runs inside the cleanup boundary and the
 * connection is closed on success, on init failure, and on op failure.
 */

function openNodeConnection(db: DatabaseSync, label: string): OpenableConnection {
  return {
    id: label,
    async execAsync(sql: string) {
      db.exec(sql);
    },
    async getFirstAsync<T>(sql: string, ...params: unknown[]) {
      const row = db.prepare(sql).get(...(params as import('node:sqlite').SQLInputValue[])) as
        | T
        | null
        | undefined;
      return row ?? null;
    },
    async closeAsync() {
      // no-op; connection lifecycle is asserted by the test's outer wrapper
    },
  };
}

function sqliteDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  return db;
}

describe('withIndependentConnection lifecycle (T7A F4)', () => {
  it('initializes schema inside the cleanup boundary and closes on success', async () => {
    const db = sqliteDb();
    let closes = 0;
    const conn: OpenableConnection = {
      id: 'c1',
      async execAsync(sql) {
        db.exec(sql);
      },
      async getFirstAsync<T>(sql: string, ...params: unknown[]) {
        const row = db.prepare(sql).get(...(params as import('node:sqlite').SQLInputValue[])) as
          | T
          | null
          | undefined;
        return row ?? null;
      },
      async closeAsync() {
        closes += 1;
      },
    };
    await withIndependentConnection(
      async () => conn,
      async (c) => {
        // Schema was initialized (CREATE TABLE ran) before op.
        expect(c.id).toBe('c1');
        return 'ok';
      },
    );
    expect(closes).toBe(1);
    // Schema exists after initialization.
    const names = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='project_storage'")
      .all();
    expect(names.length).toBe(1);
  });

  it('closes the connection when op throws (cleanup on failure)', async () => {
    let closes = 0;
    const conn = openNodeConnection(sqliteDb(), 'c2');
    // Patch close to count.
    const originalClose = conn.closeAsync.bind(conn);
    conn.closeAsync = async () => {
      closes += 1;
      await originalClose();
    };
    await expect(
      withIndependentConnection(
        async () => conn,
        async () => {
          throw new Error('op failed');
        },
      ),
    ).rejects.toThrow('op failed');
    expect(closes).toBe(1);
  });

  it('attempts to close even when initialization itself fails inside the boundary', async () => {
    let closes = 0;
    const conn: OpenableConnection = {
      id: 'c3',
      async execAsync(sql) {
        // Force init failure (schema creation throws).
        throw new Error(`init failed: ${sql.slice(0, 20)}`);
      },
      async getFirstAsync<U>(sql: string, ...params: unknown[]) {
        void sql;
        void params;
        return null as U | null;
      },
      async closeAsync() {
        closes += 1;
      },
    };
    await expect(
      withIndependentConnection(
        async () => conn,
        async () => 'unreached',
      ),
    ).rejects.toThrow('init failed');
    // Even though init failed, the connection is closed (no leak).
    expect(closes).toBe(1);
  });
});
