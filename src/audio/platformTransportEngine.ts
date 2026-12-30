import type { MusicalDocument } from '../music/document';
import type { WakeScheduler } from './audioBackend';
import { createTransportEngine, type TransportEngine } from './transportEngine';
import { createWebAudioBackend } from './webAudioBackend';

export const DEFAULT_LOOKAHEAD_MS = 250;
export const DEFAULT_WAKE_INTERVAL_MS = 50;

function createIntervalScheduler(): WakeScheduler {
  return {
    start(intervalMs, callback) {
      const handle = setInterval(callback, intervalMs);
      return () => clearInterval(handle);
    },
  };
}

export function createPlatformTransportEngine(getDocument: () => MusicalDocument): TransportEngine {
  return createTransportEngine({
    createBackend: createWebAudioBackend,
    scheduler: createIntervalScheduler(),
    lookaheadMs: DEFAULT_LOOKAHEAD_MS,
    wakeIntervalMs: DEFAULT_WAKE_INTERVAL_MS,
    getDocument,
  });
}
