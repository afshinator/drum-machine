import type { PlannedEvent } from '../planner/planner';
import type { AudioBackend } from './audioBackend';
import { createWebAudioBackend } from './webAudioBackend';

type FakeAudioState = {
  buffersCreated: number;
  currentTime: number;
  sources: Array<{ when: number | null; stopped: boolean }>;
};

jest.mock('react-native-audio-api', () => {
  const state = {
    buffersCreated: 0,
    currentTime: 1,
    sources: [] as Array<{ when: number | null; stopped: boolean }>,
  };
  (globalThis as unknown as { __fakeAudioState: typeof state }).__fakeAudioState = state;
  class FakeAudioContext {
    get currentTime() {
      return state.currentTime;
    }
    get sampleRate() {
      return 1000;
    }
    get destination() {
      return {};
    }
    createBuffer() {
      state.buffersCreated += 1;
      return { getChannelData: () => new Float32Array(1) };
    }
    createBufferSource() {
      const record: { when: number | null; stopped: boolean } = { when: null, stopped: false };
      state.sources.push(record);
      return {
        buffer: null,
        onended: null,
        connect() {},
        start(when?: number) {
          record.when = typeof when === 'number' ? when : 0;
        },
        stop() {
          record.stopped = true;
        },
      };
    }
    async resume() {}
    async close() {}
  }
  return { AudioContext: FakeAudioContext };
});

function fakeAudioState(): FakeAudioState {
  return (globalThis as unknown as { __fakeAudioState: FakeAudioState }).__fakeAudioState;
}

const kickEvent: PlannedEvent = {
  occurrenceId: 'kick:0/1@cycle0',
  trackId: 'kick',
  position: { numerator: 0, denominator: 1 },
  cycle: 0,
  onsetMs: 0,
};

function createPreparedBackend(): AudioBackend & { prepare?: () => void } {
  const backend = createWebAudioBackend() as AudioBackend & { prepare?: () => void };
  const state = fakeAudioState();
  state.buffersCreated = 0;
  state.currentTime = 1;
  state.sources = [];
  if (typeof backend.prepare === 'function') backend.prepare();
  return backend;
}

describe('web audio backend', () => {
  it('prepares kick and snare buffers before scheduling', () => {
    const backend = createPreparedBackend();
    expect(typeof backend.prepare).toBe('function');
    expect(fakeAudioState().buffersCreated).toBe(2);
  });

  it('skips expired onsets instead of clamping them', () => {
    const backend = createPreparedBackend();
    const state = fakeAudioState();
    backend.scheduleVoice(kickEvent, 500);
    expect(state.sources).toEqual([]);
  });

  it('schedules future voices at audio-clock relative times and stops active voices', () => {
    const backend = createPreparedBackend();
    const state = fakeAudioState();
    backend.scheduleVoice(kickEvent, 2000);
    expect(state.sources).toEqual([{ when: 2, stopped: false }]);
    backend.stopAllVoices();
    expect(state.sources).toEqual([{ when: 2, stopped: true }]);
  });
});
