import type { ProjectStoragePort } from '../storage/projectStoragePort';

/**
 * Pure payload-exposure wrapper (F3): wraps any ProjectStoragePort and exposes
 * the last saved/loaded payload and a calls log. Importable in node jest
 * without pulling expo-sqlite, so the payload-recording regression is testable.
 */
export type StorageCallRecord = {
  readonly kind: 'save' | 'load';
  readonly at: number;
  readonly ok: boolean;
  readonly detail?: string;
  /** The payload involved (attempted save, or loaded/reopened payload). */
  readonly payload?: string;
};

export type PayloadRecordingStorage = ProjectStoragePort & {
  readonly calls: StorageCallRecord[];
  readonly lastSavedPayload: string | null;
  readonly lastLoadedPayload: string | null;
};

export function createPayloadRecordingStorage(inner: ProjectStoragePort): PayloadRecordingStorage {
  let lastSavedPayloadValue: string | null = null;
  let lastLoadedPayloadValue: string | null = null;
  const calls: StorageCallRecord[] = [];
  return {
    calls,
    get lastSavedPayload(): string | null {
      return lastSavedPayloadValue;
    },
    get lastLoadedPayload(): string | null {
      return lastLoadedPayloadValue;
    },
    async saveProject(serialized: string): Promise<void> {
      try {
        await inner.saveProject(serialized);
        lastSavedPayloadValue = serialized;
        calls.push({ kind: 'save', at: Date.now(), ok: true, payload: serialized });
      } catch (error) {
        // A failed attempt carries the payload it tried and ok:false (F3.3).
        calls.push({
          kind: 'save',
          at: Date.now(),
          ok: false,
          detail: error instanceof Error ? error.message : String(error),
          payload: serialized,
        });
        throw error;
      }
    },
    async loadProject(): Promise<string | null> {
      try {
        const value = await inner.loadProject();
        lastLoadedPayloadValue = value;
        calls.push({ kind: 'load', at: Date.now(), ok: true, payload: value ?? '' });
        return value;
      } catch (error) {
        calls.push({
          kind: 'load',
          at: Date.now(),
          ok: false,
          detail: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
    },
  };
}
