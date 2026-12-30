import type { PlannedEvent } from '../planner/planner';

export type AudioBackend = {
  nowMs(): number;
  resume(): Promise<void>;
  close(): Promise<void>;
  scheduleVoice(event: PlannedEvent, whenMs: number): void;
  stopAllVoices(): void;
};

export type WakeScheduler = {
  start(intervalMs: number, callback: () => void): () => void;
};

export type TransportState = 'stopped' | 'starting' | 'playing' | 'paused';

export type TransportSnapshot = {
  readonly state: TransportState;
  readonly error: string | null;
};
