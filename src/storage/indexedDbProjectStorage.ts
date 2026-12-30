import { PROJECT_STORAGE_KEY } from '../config/projectStorageKey';
import type { ProjectStoragePort } from './projectStoragePort';

export const INDEXED_DB_NAME = 'drum-machine';
export const INDEXED_DB_STORE = 'projects';

export type IndexedDbProjectStorageOptions = {
  readonly key?: string;
  readonly databaseName?: string;
  readonly storeName?: string;
};

function storageError(error: unknown, fallback: string): Error {
  if (error instanceof Error) return error;
  if (typeof error === 'object' && error !== null) {
    const candidate = error as { name?: unknown; message?: unknown };
    if (typeof candidate.message === 'string') {
      const result = new Error(candidate.message);
      if (typeof candidate.name === 'string') result.name = candidate.name;
      return result;
    }
  }
  return new Error(fallback);
}

function openDatabase(databaseName: string, storeName: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this environment'));
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(databaseName, 1);
    } catch (error) {
      reject(storageError(error, 'IndexedDB open failed'));
      return;
    }
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(storeName)) {
        database.createObjectStore(storeName);
      }
    };
    request.onerror = () => reject(storageError(request.error, 'IndexedDB open failed'));
    request.onsuccess = () => resolve(request.result);
  });
}

function beginWriteTransaction(database: IDBDatabase, storeName: string): IDBTransaction {
  let transaction: IDBTransaction;
  try {
    transaction = database.transaction(storeName, 'readwrite', { durability: 'strict' });
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('IndexedDB strict durability is unsupported by this browser');
    }
    throw error;
  }
  const durability = (transaction as IDBTransaction & { readonly durability?: string }).durability;
  if (durability !== 'strict') {
    try {
      transaction.abort();
    } catch {
      // The transaction may already be inactive.
    }
    throw new Error(
      `IndexedDB strict durability is unsupported by this browser (durability: ${String(durability)})`,
    );
  }
  return transaction;
}

async function writeProject(
  databaseName: string,
  storeName: string,
  key: string,
  serialized: string,
): Promise<void> {
  const database = await openDatabase(databaseName, storeName);
  try {
    await new Promise<void>((resolve, reject) => {
      let transaction: IDBTransaction;
      try {
        transaction = beginWriteTransaction(database, storeName);
      } catch (error) {
        reject(storageError(error, 'IndexedDB transaction failed'));
        return;
      }
      let settled = false;
      const fail = (error: unknown, fallback: string) => {
        if (settled) return;
        settled = true;
        reject(storageError(error, fallback));
      };
      transaction.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      transaction.onerror = () => fail(transaction.error, 'IndexedDB transaction failed');
      transaction.onabort = () => fail(transaction.error, 'IndexedDB transaction aborted');
      try {
        transaction.objectStore(storeName).put(serialized, key);
      } catch (error) {
        try {
          transaction.abort();
        } catch {
          // The transaction may already be inactive after a synchronous failure.
        }
        fail(error, 'IndexedDB write failed');
      }
    });
  } finally {
    database.close();
  }
}

async function readProject(
  databaseName: string,
  storeName: string,
  key: string,
): Promise<string | null> {
  const database = await openDatabase(databaseName, storeName);
  try {
    return await new Promise<string | null>((resolve, reject) => {
      let transaction: IDBTransaction;
      try {
        transaction = database.transaction(storeName, 'readonly');
      } catch (error) {
        reject(storageError(error, 'IndexedDB transaction failed'));
        return;
      }
      let settled = false;
      const fail = (error: unknown, fallback: string) => {
        if (settled) return;
        settled = true;
        reject(storageError(error, fallback));
      };
      transaction.onerror = () => fail(transaction.error, 'IndexedDB transaction failed');
      transaction.onabort = () => fail(transaction.error, 'IndexedDB transaction aborted');
      try {
        const request = transaction.objectStore(storeName).get(key);
        request.onsuccess = () => {
          if (settled) return;
          const result: unknown = request.result;
          if (result === undefined) {
            settled = true;
            resolve(null);
            return;
          }
          if (typeof result !== 'string') {
            settled = true;
            reject(new Error('stored project payload is not a string'));
            return;
          }
          settled = true;
          resolve(result);
        };
        request.onerror = () => fail(request.error, 'IndexedDB read failed');
      } catch (error) {
        fail(error, 'IndexedDB read failed');
      }
    });
  } finally {
    database.close();
  }
}

export function createIndexedDbProjectStorage(
  options: IndexedDbProjectStorageOptions = {},
): ProjectStoragePort {
  const key = options.key ?? PROJECT_STORAGE_KEY;
  const databaseName = options.databaseName ?? INDEXED_DB_NAME;
  const storeName = options.storeName ?? INDEXED_DB_STORE;

  return {
    saveProject: (serialized) => writeProject(databaseName, storeName, key, serialized),
    loadProject: () => readProject(databaseName, storeName, key),
  };
}
