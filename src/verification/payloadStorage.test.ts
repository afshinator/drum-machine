import type { ProjectStoragePort } from '../storage/projectStoragePort';
import { createPayloadRecordingStorage } from './payloadStorage';

class MemoryStorage implements ProjectStoragePort {
  stored: string | null = null;
  async saveProject(serialized: string): Promise<void> {
    this.stored = serialized;
  }
  async loadProject(): Promise<string | null> {
    return this.stored;
  }
}

describe('payload recording storage (T7A F3)', () => {
  it('records the saved and loaded payload as live values after successful operations', async () => {
    const inner = new MemoryStorage();
    const storage = createPayloadRecordingStorage(inner);

    await storage.saveProject('{"revision":3}');
    expect(storage.lastSavedPayload).toBe('{"revision":3}');

    const loaded = await storage.loadProject();
    expect(loaded).toBe('{"revision":3}');
    expect(storage.lastLoadedPayload).toBe('{"revision":3}');
  });

  it('does not record a failed save payload and records the error call', async () => {
    class FailingStorage implements ProjectStoragePort {
      async saveProject(_serialized: string): Promise<void> {
        throw new Error('quota exceeded');
      }
      async loadProject(): Promise<string | null> {
        return null;
      }
    }
    const storage = createPayloadRecordingStorage(new FailingStorage());
    await expect(storage.saveProject('{"revision":9}')).rejects.toThrow('quota exceeded');
    expect(storage.lastSavedPayload).toBeNull();
    // A failed attempt is identifiable: ok:false + the attempted payload (F3.3).
    expect(storage.calls.at(-1)).toMatchObject({
      kind: 'save',
      ok: false,
      payload: '{"revision":9}',
    });
  });

  it('remains a live getter after further operations (regression for F3)', async () => {
    const inner = new MemoryStorage();
    const storage = createPayloadRecordingStorage(inner);
    await storage.saveProject('{"revision":1}');
    expect(storage.lastSavedPayload).toBe('{"revision":1}');
    await storage.saveProject('{"revision":2}');
    expect(storage.lastSavedPayload).toBe('{"revision":2}');
  });
});
