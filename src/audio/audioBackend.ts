import type { PlannedEvent } from '../planner/planner';

export type AudioBackend = {
  prepare(): void;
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

export type LateEventReport = {
  readonly occurrenceIds: readonly string[];
  readonly expiredFromMs: number;
  readonly expiredToMs: number;
  readonly truncated: boolean;
};

export type TransportSnapshot = {
  readonly state: TransportState;
  readonly error: string | null;
  readonly lateSkippedCount: number;
};
