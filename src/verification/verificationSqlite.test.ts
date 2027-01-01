import { openVerificationConnection } from './verificationSqlite';

describe('verification SQLite connection open (T7A F4.1)', () => {
  it('requests {useNewConnection:true} from the native open (Expo SDK 58 defaults to false)', async () => {
    const calls: Array<[string, unknown]> = [];
    const dbStub = {
      execAsync: async () => {},
      getFirstAsync: async () => null,
      closeAsync: async () => {},
    };
    const openNative = async (name: string, options?: { useNewConnection?: boolean }) => {
      calls.push([name, options]);
      return dbStub;
    };

    const conn = await openVerificationConnection(openNative);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.[0]).toBe('drum-machine.db');
    expect(calls[0]?.[1]).toEqual({ useNewConnection: true });
    expect(conn.id).toBe('verification-connection');
  });

  it('uses the production database-name constant', async () => {
    const names: string[] = [];
    const openNative = async (name: string) => {
      names.push(name);
      return {
        execAsync: async () => {},
        getFirstAsync: async () => null,
        closeAsync: async () => {},
      };
    };
    await openVerificationConnection(openNative);
    expect(names).toEqual(['drum-machine.db']);
  });
});
