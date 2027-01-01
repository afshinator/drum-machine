import { CREATE_TABLE_SQL, type FaultSqlLike } from './faultDatabase';

/**
 * Shared verification-connection lifecycle: opens an independently owned
 * connection, initializes the schema INSIDE the cleanup boundary, runs op, and
 * always closes the connection (including when init or op throws). Driveable
 * from the device path (expo-sqlite) and the test path (node:sqlite) so init
 * and cleanup failure paths can be exercised (F4).
 */

export type OpenableConnection = FaultSqlLike & {
  readonly id: string;
  closeAsync(): Promise<void>;
};

export type OpenConnection = () => Promise<OpenableConnection>;

export async function withIndependentConnection<T>(
  open: OpenConnection,
  op: (db: OpenableConnection) => Promise<T>,
): Promise<T> {
  const db = await open();
  try {
    // Initialization inside the cleanup boundary (F4).
    await db.execAsync(CREATE_TABLE_SQL);
    return await op(db);
  } finally {
    await db.closeAsync();
  }
}
