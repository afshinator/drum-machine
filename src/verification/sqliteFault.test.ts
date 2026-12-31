import { DatabaseSync } from 'node:sqlite';

// Reproduces the T7A SQLite trigger fault-injection semantics that the on-device
// recordingStorage uses: a real BEFORE INSERT/UPDATE trigger rejecting the
// production adapter's upsert, prior committed state preserved, failure
// reported, and normal save restored after dropping the trigger. Run under the
// node jest project against Node's real SQLite (same SQL as the device path).
function makeDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE project_storage (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)');
  return db;
}

describe('SQLite trigger fault injection (T7A evidence)', () => {
  it('rejects the adapter write, preserves prior committed state, and restores saving after trigger removal', () => {
    const db = makeDb();
    // Prior committed state.
    db.prepare('INSERT INTO project_storage (key, value) VALUES (?, ?)').run('k', 'committed');

    // Install the fault triggers.
    db.exec(
      "CREATE TRIGGER reject_insert BEFORE INSERT ON project_storage FOR EACH ROW BEGIN SELECT RAISE(ABORT, 't7a-induced-write-failure'); END",
    );
    db.exec(
      "CREATE TRIGGER reject_update BEFORE UPDATE OF value ON project_storage FOR EACH ROW BEGIN SELECT RAISE(ABORT, 't7a-induced-write-failure'); END",
    );

    // Production adapter upsert must be rejected at the DB level.
    let error: unknown = null;
    try {
      db.prepare(
        'INSERT INTO project_storage (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      ).run('k', 'new');
    } catch (e) {
      error = e;
    }
    // The thrown value may come from a different Error realm; check the message.
    expect(String((error as { message?: unknown })?.message ?? error)).toContain(
      't7a-induced-write-failure',
    );

    // Prior committed state intact after the failed write.
    expect(db.prepare('SELECT value FROM project_storage WHERE key = ?').get('k')).toEqual({
      value: 'committed',
    });

    // Remove the fault; a subsequent save succeeds.
    db.exec('DROP TRIGGER IF EXISTS reject_insert; DROP TRIGGER IF EXISTS reject_update;');
    db.prepare(
      'INSERT INTO project_storage (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    ).run('k', 'afterdrop');
    expect(db.prepare('SELECT value FROM project_storage WHERE key = ?').get('k')).toEqual({
      value: 'afterdrop',
    });
  });

  it('reports the real failure message and preserves in-memory-write capability after fault removal', () => {
    const db = makeDb();
    db.exec(
      "CREATE TRIGGER reject_insert BEFORE INSERT ON project_storage FOR EACH ROW BEGIN SELECT RAISE(ABORT, 't7a-induced-write-failure'); END",
    );
    // A fresh insert under fault is rejected.
    expect(() =>
      db
        .prepare(
          'INSERT INTO project_storage (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        )
        .run('a', 'x'),
    ).toThrow(/t7a-induced-write-failure/);
    db.exec('DROP TRIGGER IF EXISTS reject_insert;');
    db.prepare(
      'INSERT INTO project_storage (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    ).run('a', 'x');
    expect(db.prepare('SELECT value FROM project_storage WHERE key = ?').get('a')).toEqual({
      value: 'x',
    });
  });
});
