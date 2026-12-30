import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { AudioBackend, ScheduleOutcome, WakeScheduler } from '../audio/audioBackend';
import { createTransportEngine } from '../audio/transportEngine';
import { type MusicalDocument, parseDocument } from '../music/document';
import type { PlannedEvent } from '../planner/planner';
import { serializeDocument } from '../storage/projectPayload';
import type { ProjectStoragePort } from '../storage/projectStoragePort';
import { PatternGrid } from './PatternGrid';
import { tokens } from './styles';

type Clock = { value: number };

function fixtureDocument(): MusicalDocument {
  const result = parseDocument({
    version: 1,
    revision: 5,
    tempo: { bpm: 120 },
    meter: { beatsPerBar: 4, beatUnit: 4 },
    lengthBeats: { numerator: 4, denominator: 1 },
    hits: [
      { trackId: 'kick', position: { numerator: 0, denominator: 1 } },
      { trackId: 'kick', position: { numerator: 2, denominator: 1 } },
    ],
  });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.document;
}

function memoryStorage(initial: string): ProjectStoragePort {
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

function createFakeBackend(clock: Clock) {
  const scheduled: Array<{ occurrenceId: string; whenMs: number }> = [];
  let closeCalls = 0;
  const backend: AudioBackend = {
    prepare: () => {},
    nowMs: () => clock.value,
    resume: async () => {},
    close: async () => {
      closeCalls += 1;
    },
    scheduleVoice: (event: PlannedEvent, whenMs: number): ScheduleOutcome => {
      scheduled.push({ occurrenceId: event.occurrenceId, whenMs });
      return 'scheduled';
    },
    stopAllVoices: () => {},
  };
  return {
    backend,
    scheduled,
    get closeCalls() {
      return closeCalls;
    },
  };
}

function createManualScheduler() {
  let callback: (() => void) | null = null;
  let starts = 0;
  const scheduler: WakeScheduler = {
    start(_intervalMs, wake) {
      starts += 1;
      callback = wake;
      return () => {
        if (callback === wake) callback = null;
      };
    },
  };
  return {
    scheduler,
    get starts() {
      return starts;
    },
    tick() {
      callback?.();
    },
  };
}

function cellChecked(cell: {
  props: { accessibilityState?: { checked?: boolean }; 'aria-checked'?: boolean };
}): boolean {
  return cell.props.accessibilityState?.checked === true || cell.props['aria-checked'] === true;
}

describe('live edit integration', () => {
  it('applies a live grid edit during playback within the committed-horizon policy without restart', async () => {
    const clock: Clock = { value: -100 };
    const fakeBackend = createFakeBackend(clock);
    const manual = createManualScheduler();
    const storage = memoryStorage(serializeDocument(fixtureDocument()));
    const captured: { getDocument: (() => MusicalDocument) | null } = { getDocument: null };
    let nextWakeMs = -50;
    const tickTo = (targetMs: number) => {
      while (nextWakeMs <= targetMs) {
        clock.value = nextWakeMs;
        manual.tick();
        nextWakeMs += 50;
      }
      clock.value = targetMs;
    };

    const utils = await render(
      <PatternGrid
        storage={storage}
        createTransportEngine={(documentProvider) => {
          captured.getDocument = documentProvider;
          return createTransportEngine({
            createBackend: () => fakeBackend.backend,
            scheduler: manual.scheduler,
            lookaheadMs: 600,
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
    await fireEvent.press(utils.getByTestId('play-button'));
    await waitFor(() => {
      expect(utils.getByTestId('transport-status').props.children).toBe('Playing');
    });
    await act(async () => {
      tickTo(300);
    });
    expect(fakeBackend.scheduled).toEqual([{ occurrenceId: 'kick:0/1@cycle0', whenMs: 0 }]);

    clock.value = 320;
    await fireEvent.press(utils.getByTestId('cell-snare-1'));
    expect(cellChecked(utils.getByTestId('cell-snare-1'))).toBe(true);
    expect(StyleSheet.flatten(utils.getByTestId('cell-snare-1').props.style).backgroundColor).toBe(
      tokens.color.cellActive,
    );
    expect(captured.getDocument?.().revision).toBe(6);
    expect(utils.getByTestId('transport-status').props.children).toBe('Playing');
    expect(manual.starts).toBe(1);
    expect(fakeBackend.closeCalls).toBe(0);

    await act(async () => {
      tickTo(1950);
    });
    expect(fakeBackend.scheduled).toEqual([
      { occurrenceId: 'kick:0/1@cycle0', whenMs: 0 },
      { occurrenceId: 'kick:2/1@cycle0', whenMs: 1000 },
      { occurrenceId: 'kick:0/1@cycle1', whenMs: 2000 },
      { occurrenceId: 'snare:1/1@cycle1', whenMs: 2500 },
    ]);
    expect(fakeBackend.scheduled.some((item) => item.occurrenceId === 'snare:1/1@cycle0')).toBe(
      false,
    );
    expect(new Set(fakeBackend.scheduled.map((item) => item.occurrenceId)).size).toBe(
      fakeBackend.scheduled.length,
    );
    expect(utils.getByTestId('transport-status').props.children).toBe('Playing');
    expect(manual.starts).toBe(1);
    expect(fakeBackend.closeCalls).toBe(0);
  });
});
