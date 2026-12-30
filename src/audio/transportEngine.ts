import type { MusicalDocument } from '../music/document';
import { planEvents } from '../planner/planner';
import type {
  AudioBackend,
  TransportSnapshot,
  TransportState,
  WakeScheduler,
} from './audioBackend';

export type TransportEngineConfig = {
  readonly createBackend: () => AudioBackend;
  readonly scheduler: WakeScheduler;
  readonly lookaheadMs: number;
  readonly wakeIntervalMs: number;
  readonly getDocument: () => MusicalDocument;
};

export type TransportEngine = {
  play(): Promise<void>;
  pause(): void;
  resume(): Promise<void>;
  stop(): void;
  dispose(): void;
  getSnapshot(): TransportSnapshot;
  getPlayheadPositionMs(): number;
  subscribeTransport(listener: (snapshot: TransportSnapshot) => void): () => void;
  subscribePlayhead(listener: (positionMs: number) => void): () => void;
};

type InternalState =
  | { readonly kind: 'stopped' }
  | { readonly kind: 'starting' }
  | { readonly kind: 'paused'; readonly positionMs: number }
  | {
      readonly kind: 'playing';
      readonly anchorAudioMs: number;
      frontierMs: number;
    };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createTransportEngine(config: TransportEngineConfig): TransportEngine {
  const { createBackend, scheduler, lookaheadMs, wakeIntervalMs, getDocument } = config;
  if (!Number.isFinite(lookaheadMs) || lookaheadMs <= 0) {
    throw new RangeError(`lookaheadMs must be a positive finite number, received ${lookaheadMs}`);
  }
  if (!Number.isFinite(wakeIntervalMs) || wakeIntervalMs <= 0) {
    throw new RangeError(
      `wakeIntervalMs must be a positive finite number, received ${wakeIntervalMs}`,
    );
  }

  let state: InternalState = { kind: 'stopped' };
  let error: string | null = null;
  let backend: AudioBackend | null = null;
  let stopScheduler: (() => void) | null = null;
  let operationToken = 0;
  let snapshot: TransportSnapshot = { state: 'stopped', error: null };
  const transportListeners = new Set<(snapshot: TransportSnapshot) => void>();
  const playheadListeners = new Set<(positionMs: number) => void>();

  const currentPositionMs = (): number => {
    switch (state.kind) {
      case 'playing':
        return backend ? Math.max(0, backend.nowMs() - state.anchorAudioMs) : 0;
      case 'paused':
        return state.positionMs;
      default:
        return 0;
    }
  };

  const notifyPlayhead = (): void => {
    const positionMs = currentPositionMs();
    for (const listener of [...playheadListeners]) {
      listener(positionMs);
    }
  };

  const updateSnapshot = (): void => {
    const nextState: TransportState = state.kind;
    if (snapshot.state === nextState && snapshot.error === error) return;
    snapshot = { state: nextState, error };
    for (const listener of [...transportListeners]) {
      listener(snapshot);
    }
  };

  const stopWakeLoop = (): void => {
    if (!stopScheduler) return;
    const stop = stopScheduler;
    stopScheduler = null;
    stop();
  };

  const wake = (): void => {
    if (state.kind !== 'playing' || !backend) return;
    const musicalNow = backend.nowMs() - state.anchorAudioMs;
    const targetFrontierMs = musicalNow + lookaheadMs;
    if (targetFrontierMs > state.frontierMs) {
      const events = planEvents(getDocument(), {
        startMs: state.frontierMs,
        endMs: targetFrontierMs,
      });
      for (const event of events) {
        if (event.onsetMs < musicalNow) continue;
        backend.scheduleVoice(event, state.anchorAudioMs + event.onsetMs);
      }
      state.frontierMs = targetFrontierMs;
    }
    notifyPlayhead();
  };

  const startWakeLoop = (): void => {
    stopWakeLoop();
    stopScheduler = scheduler.start(wakeIntervalMs, wake);
  };

  const closeBackendQuietly = async (target: AudioBackend): Promise<void> => {
    try {
      await target.close();
    } catch {
      // Closing a failed context is best effort; the failure is reported from resume().
    }
  };

  const reportStartFailure = (message: string): void => {
    state = { kind: 'stopped' };
    error = `Audio unavailable: ${message}`;
    updateSnapshot();
    notifyPlayhead();
  };

  const ensureBackendRunning = async (token: number): Promise<AudioBackend | null> => {
    let candidate: AudioBackend;
    try {
      candidate = backend ?? createBackend();
      backend = candidate;
    } catch (creationError) {
      if (token !== operationToken) return null;
      reportStartFailure(errorMessage(creationError));
      return null;
    }

    try {
      await candidate.resume();
    } catch {
      if (token !== operationToken) return null;
      await closeBackendQuietly(candidate);
      if (token !== operationToken) return null;

      try {
        candidate = createBackend();
        backend = candidate;
      } catch (recreateError) {
        if (token !== operationToken) return null;
        reportStartFailure(errorMessage(recreateError));
        return null;
      }

      try {
        await candidate.resume();
      } catch (secondError) {
        if (token !== operationToken) return null;
        backend = null;
        await closeBackendQuietly(candidate);
        if (token !== operationToken) return null;
        reportStartFailure(errorMessage(secondError));
        return null;
      }
    }

    if (token !== operationToken) return null;
    return candidate;
  };

  const startWakeLoopAndPlay = (positionMs: number, activeBackend: AudioBackend): void => {
    const anchorAudioMs = activeBackend.nowMs() - positionMs;
    state = { kind: 'playing', anchorAudioMs, frontierMs: positionMs };
    error = null;
    updateSnapshot();
    wake();
    startWakeLoop();
  };

  const play = async (): Promise<void> => {
    if (state.kind !== 'stopped') return;
    operationToken += 1;
    const token = operationToken;
    error = null;
    state = { kind: 'starting' };
    updateSnapshot();
    notifyPlayhead();
    const activeBackend = await ensureBackendRunning(token);
    if (!activeBackend || token !== operationToken) return;
    startWakeLoopAndPlay(0, activeBackend);
  };

  const resume = async (): Promise<void> => {
    if (state.kind !== 'paused') return;
    const preservedPositionMs = state.positionMs;
    operationToken += 1;
    const token = operationToken;
    error = null;
    state = { kind: 'starting' };
    updateSnapshot();
    const activeBackend = await ensureBackendRunning(token);
    if (!activeBackend || token !== operationToken) return;
    startWakeLoopAndPlay(preservedPositionMs, activeBackend);
  };

  const pause = (): void => {
    if (state.kind !== 'playing') return;
    const positionMs = currentPositionMs();
    operationToken += 1;
    stopWakeLoop();
    backend?.stopAllVoices();
    state = { kind: 'paused', positionMs };
    updateSnapshot();
    notifyPlayhead();
  };

  const stop = (): void => {
    operationToken += 1;
    stopWakeLoop();
    backend?.stopAllVoices();
    state = { kind: 'stopped' };
    error = null;
    updateSnapshot();
    notifyPlayhead();
  };

  const dispose = (): void => {
    operationToken += 1;
    stopWakeLoop();
    backend?.stopAllVoices();
    const activeBackend = backend;
    backend = null;
    state = { kind: 'stopped' };
    error = null;
    transportListeners.clear();
    playheadListeners.clear();
    if (activeBackend) {
      void activeBackend.close().catch(() => {});
    }
  };

  return {
    play,
    pause,
    resume,
    stop,
    dispose,
    getSnapshot: () => snapshot,
    getPlayheadPositionMs: currentPositionMs,
    subscribeTransport: (listener) => {
      transportListeners.add(listener);
      return () => {
        transportListeners.delete(listener);
      };
    },
    subscribePlayhead: (listener) => {
      playheadListeners.add(listener);
      return () => {
        playheadListeners.delete(listener);
      };
    },
  };
}
