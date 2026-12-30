import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { AudioBackend, WakeScheduler } from '../audio/audioBackend';
import { createTransportEngine } from '../audio/transportEngine';
import { type MusicalDocument, parseDocument } from '../music/document';
import type { PlannedEvent } from '../planner/planner';
import { serializeDocument } from '../storage/projectPayload';
import type { ProjectStoragePort } from '../storage/projectStoragePort';
import { PatternGrid } from './PatternGrid';

let mockGridSurfaceRenderCount = 0;

jest.mock('./PatternGridSurface', () => {
  const actual = jest.requireActual(
    './PatternGridSurface',
  ) as typeof import('./PatternGridSurface');
  return {
    PatternGridSurface: (props: Parameters<typeof actual.PatternGridSurface>[0]) => {
      mockGridSurfaceRenderCount += 1;
      return actual.PatternGridSurface(props);
    },
  };
});

function savedDocument(): MusicalDocument {
  const result = parseDocument({
    version: 1,
    revision: 5,
    tempo: { bpm: 120 },
    meter: { beatsPerBar: 4, beatUnit: 4 },
    lengthBeats: { numerator: 4, denominator: 1 },
    hits: [{ trackId: 'kick', position: { numerator: 0, denominator: 1 } }],
  });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.document;
}

function memoryStorage(initial: string | null): ProjectStoragePort {
  let value = initial;
  return {
    async saveProject(serialized) {
      value = serialized;
    },
    async loadProject() {
      return value;
    },
  };
}

function createFakeBackend(clock: { value: number }, resumeImpl: () => Promise<void>) {
  const scheduled: Array<{ occurrenceId: string; whenMs: number }> = [];
  let stopAllCalls = 0;
  const backend: AudioBackend = {
    prepare: () => {},
    nowMs: () => clock.value,
    resume: resumeImpl,
    close: async () => {},
    scheduleVoice: (event: PlannedEvent, whenMs: number) => {
      scheduled.push({ occurrenceId: event.occurrenceId, whenMs });
      return 'scheduled' as const;
    },
    stopAllVoices: () => {
      stopAllCalls += 1;
    },
  };
  return {
    backend,
    scheduled,
    get stopAllCalls() {
      return stopAllCalls;
    },
  };
}

function createManualScheduler() {
  let callback: (() => void) | null = null;
  const scheduler: WakeScheduler = {
    start(_intervalMs, wake) {
      callback = wake;
      return () => {
        if (callback === wake) callback = null;
      };
    },
  };
  return {
    scheduler,
    tick() {
      callback?.();
    },
  };
}

describe('transport UI integration', () => {
  it('updates playhead from audio-clock wakes without grid surface rerenders or document revision changes', async () => {
    const clock = { value: 0 };
    const fakeBackend = createFakeBackend(clock, () => Promise.resolve());
    const manual = createManualScheduler();
    const storage = memoryStorage(serializeDocument(savedDocument()));
    const captured: { getDocument: (() => MusicalDocument) | null } = { getDocument: null };

    const utils = await render(
      <PatternGrid
        storage={storage}
        createTransportEngine={(documentProvider) => {
          captured.getDocument = documentProvider;
          return createTransportEngine({
            createBackend: () => fakeBackend.backend,
            scheduler: manual.scheduler,
            lookaheadMs: 250,
            wakeIntervalMs: 50,
            startupHeadroomMs: 100,
            getDocument: documentProvider,
          });
        }}
      />,
    );

    await waitFor(() => {
      expect(utils.getByTestId('play-button').props.accessibilityState?.disabled).toBe(false);
    });
    expect(utils.getByTestId('transport-status').props.children).toBe('Stopped');
    expect(utils.getByTestId('pause-button').props.accessibilityState?.disabled).toBe(true);
    expect(utils.getByTestId('resume-button').props.accessibilityState?.disabled).toBe(true);
    expect(utils.getByTestId('stop-button').props.accessibilityState?.disabled).toBe(true);

    await fireEvent.press(utils.getByTestId('play-button'));
    await waitFor(() => {
      expect(utils.getByTestId('transport-status').props.children).toBe('Playing');
    });
    expect(fakeBackend.scheduled).toEqual([{ occurrenceId: 'kick:0/1@cycle0', whenMs: 100 }]);

    const markerLeft = () =>
      StyleSheet.flatten(utils.getByTestId('playhead-marker').props.style).left;
    expect(markerLeft()).toBe('0%');
    mockGridSurfaceRenderCount = 0;

    await act(async () => {
      clock.value = 600;
      manual.tick();
    });
    expect(markerLeft()).toBe('25%');
    await act(async () => {
      clock.value = 1100;
      manual.tick();
    });
    expect(markerLeft()).toBe('50%');
    expect(mockGridSurfaceRenderCount).toBe(0);
    expect(captured.getDocument?.().revision).toBe(5);
    expect(captured.getDocument?.().hits).toEqual(savedDocument().hits);

    await fireEvent.press(utils.getByTestId('pause-button'));
    await waitFor(() => {
      expect(utils.getByTestId('transport-status').props.children).toBe('Paused');
    });
    expect(markerLeft()).toBe('50%');
    await act(async () => {
      clock.value = 3000;
      manual.tick();
    });
    expect(markerLeft()).toBe('50%');

    await fireEvent.press(utils.getByTestId('resume-button'));
    await waitFor(() => {
      expect(utils.getByTestId('transport-status').props.children).toBe('Playing');
    });
    await act(async () => {
      clock.value = 3600;
      manual.tick();
    });
    expect(markerLeft()).toBe('75%');

    await fireEvent.press(utils.getByTestId('stop-button'));
    await waitFor(() => {
      expect(utils.getByTestId('transport-status').props.children).toBe('Stopped');
    });
    expect(markerLeft()).toBe('0%');
    expect(fakeBackend.stopAllCalls).toBeGreaterThanOrEqual(2);
    expect(captured.getDocument?.().revision).toBe(5);
  });

  it('reports terminal audio start failure in transport status', async () => {
    const clock = { value: 0 };
    const fakeBackend = createFakeBackend(clock, () =>
      Promise.reject(new Error('no audio device')),
    );
    const manual = createManualScheduler();
    const storage = memoryStorage(serializeDocument(savedDocument()));

    const utils = await render(
      <PatternGrid
        storage={storage}
        createTransportEngine={(documentProvider) =>
          createTransportEngine({
            createBackend: () => fakeBackend.backend,
            scheduler: manual.scheduler,
            lookaheadMs: 250,
            wakeIntervalMs: 50,
            startupHeadroomMs: 100,
            getDocument: documentProvider,
          })
        }
      />,
    );

    await waitFor(() => {
      expect(utils.getByTestId('play-button').props.accessibilityState?.disabled).toBe(false);
    });
    await fireEvent.press(utils.getByTestId('play-button'));
    await waitFor(() => {
      expect(utils.getByTestId('transport-status').props.children).toBe(
        'Audio error: Audio unavailable: no audio device',
      );
    });
    expect(utils.getByTestId('play-button').props.accessibilityState?.disabled).toBe(false);
    expect(fakeBackend.scheduled).toEqual([]);
  });

  it('shows an unknown late-skip count in transport status after a truncated gap', async () => {
    const clock = { value: 0 };
    const fakeBackend = createFakeBackend(clock, () => Promise.resolve());
    const manual = createManualScheduler();
    const storage = memoryStorage(serializeDocument(savedDocument()));

    const utils = await render(
      <PatternGrid
        storage={storage}
        createTransportEngine={(documentProvider) =>
          createTransportEngine({
            createBackend: () => fakeBackend.backend,
            scheduler: manual.scheduler,
            lookaheadMs: 250,
            wakeIntervalMs: 50,
            startupHeadroomMs: 100,
            getDocument: documentProvider,
          })
        }
      />,
    );

    await waitFor(() => {
      expect(utils.getByTestId('play-button').props.accessibilityState?.disabled).toBe(false);
    });
    await fireEvent.press(utils.getByTestId('play-button'));
    await waitFor(() => {
      expect(utils.getByTestId('transport-status').props.children).toBe('Playing');
    });
    await act(async () => {
      clock.value = 600_100;
      manual.tick();
    });
    expect(utils.getByTestId('transport-status').props.children).toBe(
      'Playing · late skipped count unknown',
    );
  });
});
