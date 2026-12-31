import type { MusicalDocument } from '../music/document';
import { MAX_PLAN_QUERY_MS, type PlannedEvent, planEvents } from '../planner/planner';
import type {
  AudioBackend,
  LateEventReport,
  TransportSnapshot,
  TransportState,
  WakeScheduler,
} from './audioBackend';

export type TransportEngineConfig = {
  readonly createBackend: () => AudioBackend;
  readonly scheduler: WakeScheduler;
  readonly lookaheadMs: number;
  readonly wakeIntervalMs: number;
  readonly startupHeadroomMs: number;
  readonly getDocument: () => MusicalDocument;
  readonly onLateEvent?: (report: LateEventReport) => void;
};

export type TransportEngine = {
  play(): Promise<void>;
  pause(): void;
  resume(): Promise<void>;
  stop(): void;
  dispose(): void;
  getSnapshot(): TransportSnapshot;
  getPlayheadPositionMs(): number;
  getDiagnostics(): {
    readonly state: TransportState;
    readonly committedFrontierMs: number | null;
    readonly anchorAudioMs: number | null;
    readonly resumePositionMs: number | null;
  };
  subscribeTransport(listener: (snapshot: TransportSnapshot) => void): () => void;
  subscribePlayhead(listener: (positionMs: number) => void): () => void;
};

type InternalState =
  | { readonly kind: 'stopped' }
  | { readonly kind: 'starting' }
  | { readonly kind: 'paused'; readonly positionMs: number }
  | {
      readonly kind: 'playing';
      readonly startAudioMs: number;
      readonly anchorAudioMs: number;
      readonly resumePositionMs: number;
      frontierMs: number;
    };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * P2 committed-horizon policy: each wake plans only newly covered time after the
 * monotonic frontier. Committed coverage is time coverage only; this P2 slice
 * never cancels or re-plans scheduling passes, so an edit inside committed
 * coverage takes effect at its next occurrence outside the frontier. Later V1
 * earliest-safe-edit semantics (D37/D58) remain required and are not narrowed by
 * this P2 limitation.
 */
export function createTransportEngine(config: TransportEngineConfig): TransportEngine {
  const {
    createBackend,
    scheduler,
    lookaheadMs,
    wakeIntervalMs,
    startupHeadroomMs,
    getDocument,
    onLateEvent,
  } = config;
  if (!Number.isFinite(lookaheadMs) || lookaheadMs <= 0) {
    throw new RangeError(`lookaheadMs must be a positive finite number, received ${lookaheadMs}`);
  }
  if (!Number.isFinite(wakeIntervalMs) || wakeIntervalMs <= 0) {
    throw new RangeError(
      `wakeIntervalMs must be a positive finite number, received ${wakeIntervalMs}`,
    );
  }
  if (!Number.isFinite(startupHeadroomMs) || startupHeadroomMs <= 0) {
    throw new RangeError(
      `startupHeadroomMs must be a positive finite number, received ${startupHeadroomMs}`,
    );
  }

  let state: InternalState = { kind: 'stopped' };
  let error: string | null = null;
  let lateSkippedCount = 0;
  let lateSkippedUnknown = false;
  let activeBackend: AudioBackend | null = null;
  let stopScheduler: (() => void) | null = null;
  let operationToken = 0;
  let snapshot: TransportSnapshot = {
    state: 'stopped',
    error: null,
    lateSkippedCount: 0,
    lateSkippedUnknown: false,
  };
  const transportListeners = new Set<(snapshot: TransportSnapshot) => void>();
  const playheadListeners = new Set<(positionMs: number) => void>();

  const currentPositionMs = (): number => {
    switch (state.kind) {
      case 'playing':
        if (!activeBackend) return state.resumePositionMs;
        try {
          return Math.max(state.resumePositionMs, activeBackend.nowMs() - state.anchorAudioMs);
        } catch {
          return state.resumePositionMs;
        }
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
    if (
      snapshot.state === nextState &&
      snapshot.error === error &&
      snapshot.lateSkippedCount === lateSkippedCount &&
      snapshot.lateSkippedUnknown === lateSkippedUnknown
    ) {
      return;
    }
    snapshot = { state: nextState, error, lateSkippedCount, lateSkippedUnknown };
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

  const closeQuietly = async (target: AudioBackend): Promise<void> => {
    try {
      await target.close();
    } catch {
      // Closing a failed context is best effort; the start failure is reported from resume/prepare.
    }
  };

  const closeInBackground = (target: AudioBackend): void => {
    void closeQuietly(target);
  };

  const stopVoicesQuietly = (target: AudioBackend | null): void => {
    if (!target) return;
    try {
      target.stopAllVoices();
    } catch {
      // Cleanup failure must not prevent transport state from reaching stopped/paused.
    }
  };

  const emitLateReport = (report: LateEventReport): void => {
    if (!report.truncated && report.occurrenceIds.length === 0) return;
    let snapshotChanged = false;
    if (report.occurrenceIds.length > 0) {
      lateSkippedCount += report.occurrenceIds.length;
      snapshotChanged = true;
    }
    if (report.truncated) {
      lateSkippedUnknown = true;
      snapshotChanged = true;
    }
    if (snapshotChanged) updateSnapshot();
    if (onLateEvent) {
      try {
        onLateEvent(report);
      } catch {
        // Reporting listeners must not break scheduling.
      }
    }
  };

  const reportStartFailure = (message: string): void => {
    state = { kind: 'stopped' };
    error = `Audio unavailable: ${message}`;
    updateSnapshot();
    notifyPlayhead();
  };

  const failPlayback = (message: string): void => {
    operationToken += 1;
    stopWakeLoop();
    const owned = activeBackend;
    activeBackend = null;
    stopVoicesQuietly(owned);
    if (owned) closeInBackground(owned);
    state = { kind: 'stopped' };
    error = `Playback failed: ${message}`;
    updateSnapshot();
    notifyPlayhead();
  };

  const wake = (): void => {
    if (state.kind !== 'playing' || !activeBackend) return;
    const playing = state;
    const backend = activeBackend;
    let musicalNow: number;
    try {
      musicalNow = Math.max(playing.resumePositionMs, backend.nowMs() - playing.anchorAudioMs);
    } catch (clockError) {
      failPlayback(`clock: ${errorMessage(clockError)}`);
      return;
    }
    const targetFrontierMs = musicalNow + lookaheadMs;

    if (musicalNow > playing.frontierMs) {
      const expiredFromMs = playing.frontierMs;
      const expiredToMs = musicalNow;
      if (expiredToMs - expiredFromMs > MAX_PLAN_QUERY_MS) {
        emitLateReport({
          occurrenceIds: [],
          missedCount: null,
          expiredFromMs,
          expiredToMs,
          truncated: true,
        });
      } else {
        let occurrenceIds: string[] = [];
        let truncated = false;
        try {
          const expiredEvents = planEvents(getDocument(), {
            startMs: expiredFromMs,
            endMs: expiredToMs,
          });
          occurrenceIds = expiredEvents.map((event) => event.occurrenceId);
        } catch {
          truncated = true;
        }
        emitLateReport({
          occurrenceIds,
          missedCount: truncated ? null : occurrenceIds.length,
          expiredFromMs,
          expiredToMs,
          truncated,
        });
      }
      playing.frontierMs = expiredToMs;
    }

    const futureStartMs = Math.max(playing.frontierMs, musicalNow);
    if (targetFrontierMs > futureStartMs) {
      let events: PlannedEvent[];
      try {
        events = planEvents(getDocument(), { startMs: futureStartMs, endMs: targetFrontierMs });
      } catch (planError) {
        failPlayback(`planner: ${errorMessage(planError)}`);
        return;
      }
      const adapterSkipped: PlannedEvent[] = [];
      for (const event of events) {
        if (event.onsetMs < musicalNow) continue;
        try {
          const outcome = backend.scheduleVoice(event, playing.anchorAudioMs + event.onsetMs);
          if (outcome === 'skipped') adapterSkipped.push(event);
        } catch (scheduleError) {
          failPlayback(`adapter: ${errorMessage(scheduleError)}`);
          return;
        }
      }
      if (adapterSkipped.length > 0) {
        const skippedOnsets = adapterSkipped.map((event) => event.onsetMs);
        emitLateReport({
          occurrenceIds: adapterSkipped.map((event) => event.occurrenceId),
          missedCount: adapterSkipped.length,
          expiredFromMs: Math.min(...skippedOnsets),
          expiredToMs: Math.max(...skippedOnsets),
          truncated: false,
        });
      }
      playing.frontierMs = targetFrontierMs;
    }
    notifyPlayhead();
  };

  const startWakeLoop = (): void => {
    stopWakeLoop();
    stopScheduler = scheduler.start(wakeIntervalMs, wake);
  };

  const ensureBackendReady = async (
    candidate: AudioBackend,
    token: number,
  ): Promise<AudioBackend | null> => {
    let current = candidate;
    try {
      await current.resume();
    } catch {
      if (token !== operationToken) {
        closeInBackground(current);
        return null;
      }
      await closeQuietly(current);
      if (token !== operationToken) return null;
      let replacement: AudioBackend;
      try {
        replacement = createBackend();
      } catch (recreateError) {
        if (token !== operationToken) return null;
        reportStartFailure(errorMessage(recreateError));
        return null;
      }
      if (token !== operationToken) {
        closeInBackground(replacement);
        return null;
      }
      try {
        await replacement.resume();
      } catch (secondError) {
        if (token !== operationToken) {
          closeInBackground(replacement);
          return null;
        }
        await closeQuietly(replacement);
        if (token !== operationToken) return null;
        reportStartFailure(errorMessage(secondError));
        return null;
      }
      if (token !== operationToken) {
        closeInBackground(replacement);
        return null;
      }
      current = replacement;
    }
    if (token !== operationToken) {
      closeInBackground(current);
      return null;
    }
    try {
      current.prepare();
    } catch (prepareError) {
      if (token !== operationToken) {
        closeInBackground(current);
        return null;
      }
      await closeQuietly(current);
      if (token !== operationToken) return null;
      reportStartFailure(`prepare: ${errorMessage(prepareError)}`);
      return null;
    }
    if (token !== operationToken) {
      closeInBackground(current);
      return null;
    }
    return current;
  };

  const startPlaying = (positionMs: number, backend: AudioBackend, token: number): void => {
    if (token !== operationToken) {
      closeInBackground(backend);
      return;
    }
    activeBackend = backend;
    error = null;
    let startAudioMs: number;
    try {
      startAudioMs = backend.nowMs() + startupHeadroomMs;
    } catch (clockError) {
      failPlayback(`clock: ${errorMessage(clockError)}`);
      return;
    }
    state = {
      kind: 'playing',
      startAudioMs,
      anchorAudioMs: startAudioMs - positionMs,
      resumePositionMs: positionMs,
      frontierMs: positionMs,
    };
    updateSnapshot();
    wake();
    if (state.kind !== 'playing' || token !== operationToken) return;
    try {
      startWakeLoop();
    } catch (schedulerError) {
      failPlayback(`scheduler: ${errorMessage(schedulerError)}`);
    }
  };

  const play = async (): Promise<void> => {
    if (state.kind !== 'stopped') return;
    operationToken += 1;
    const token = operationToken;
    error = null;
    lateSkippedCount = 0;
    lateSkippedUnknown = false;
    state = { kind: 'starting' };
    updateSnapshot();
    notifyPlayhead();
    let candidate: AudioBackend;
    try {
      candidate = createBackend();
    } catch (creationError) {
      if (token !== operationToken) return;
      reportStartFailure(errorMessage(creationError));
      return;
    }
    if (token !== operationToken) {
      closeInBackground(candidate);
      return;
    }
    const ready = await ensureBackendReady(candidate, token);
    if (!ready || token !== operationToken) return;
    startPlaying(0, ready, token);
  };

  const resume = async (): Promise<void> => {
    if (state.kind !== 'paused') return;
    const preservedPositionMs = state.positionMs;
    operationToken += 1;
    const token = operationToken;
    error = null;
    state = { kind: 'starting' };
    updateSnapshot();
    let candidate = activeBackend;
    activeBackend = null;
    if (!candidate) {
      try {
        candidate = createBackend();
      } catch (creationError) {
        if (token !== operationToken) return;
        reportStartFailure(errorMessage(creationError));
        return;
      }
    }
    if (token !== operationToken) {
      closeInBackground(candidate);
      return;
    }
    const ready = await ensureBackendReady(candidate, token);
    if (!ready || token !== operationToken) return;
    startPlaying(preservedPositionMs, ready, token);
  };

  const pause = (): void => {
    if (state.kind !== 'playing') return;
    const positionMs = currentPositionMs();
    operationToken += 1;
    stopWakeLoop();
    stopVoicesQuietly(activeBackend);
    state = { kind: 'paused', positionMs };
    updateSnapshot();
    notifyPlayhead();
  };

  const stop = (): void => {
    operationToken += 1;
    stopWakeLoop();
    const owned = activeBackend;
    activeBackend = null;
    stopVoicesQuietly(owned);
    if (owned) closeInBackground(owned);
    state = { kind: 'stopped' };
    error = null;
    updateSnapshot();
    notifyPlayhead();
  };

  const dispose = (): void => {
    operationToken += 1;
    stopWakeLoop();
    const owned = activeBackend;
    activeBackend = null;
    stopVoicesQuietly(owned);
    if (owned) closeInBackground(owned);
    state = { kind: 'stopped' };
    error = null;
    snapshot = { state: 'stopped', error: null, lateSkippedCount, lateSkippedUnknown };
    transportListeners.clear();
    playheadListeners.clear();
  };

  return {
    play,
    pause,
    resume,
    stop,
    dispose,
    getSnapshot: () => snapshot,
    getPlayheadPositionMs: currentPositionMs,
    getDiagnostics: () => {
      switch (state.kind) {
        case 'playing':
          return {
            state: 'playing',
            committedFrontierMs: state.frontierMs,
            anchorAudioMs: state.anchorAudioMs,
            resumePositionMs: state.resumePositionMs,
          };
        case 'paused':
          return {
            state: 'paused',
            committedFrontierMs: null,
            anchorAudioMs: null,
            resumePositionMs: state.positionMs,
          };
        default:
          return {
            state: state.kind,
            committedFrontierMs: null,
            anchorAudioMs: null,
            resumePositionMs: null,
          };
      }
    },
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
