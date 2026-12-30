import type { TrackId } from '../music/document';
import type { AudioBackend, ScheduleOutcome } from './audioBackend';

const SOUND_DURATION_SECONDS = 0.5;

type AudioApiModule = typeof import('react-native-audio-api');

function loadAudioApi(): AudioApiModule {
  return require('react-native-audio-api') as AudioApiModule;
}

export function createWebAudioBackend(): AudioBackend {
  const { AudioContext } = loadAudioApi();
  const context = new AudioContext();
  const buffers = new Map<TrackId, ReturnType<typeof context.createBuffer>>();
  const activeVoices = new Set<ReturnType<typeof context.createBufferSource>>();

  const createKickBuffer = () => {
    const sampleRate = context.sampleRate;
    const length = Math.max(1, Math.floor(sampleRate * SOUND_DURATION_SECONDS));
    const buffer = context.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < length; index += 1) {
      const time = index / sampleRate;
      const envelope = Math.exp(-time * 28);
      data[index] = Math.sin(2 * Math.PI * (120 - 40 * time) * time) * envelope * 0.8;
    }
    return buffer;
  };

  const createSnareBuffer = () => {
    const sampleRate = context.sampleRate;
    const length = Math.max(1, Math.floor(sampleRate * SOUND_DURATION_SECONDS));
    const buffer = context.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let noiseState = 0x12345678;
    for (let index = 0; index < length; index += 1) {
      noiseState = (noiseState * 1664525 + 1013904223) >>> 0;
      const noise = (noiseState / 0xffffffff) * 2 - 1;
      const time = index / sampleRate;
      data[index] = noise * Math.exp(-time * 32) * 0.6;
    }
    return buffer;
  };

  const bufferFor = (trackId: TrackId) => {
    const buffer = buffers.get(trackId);
    if (!buffer) {
      throw new Error(`Audio buffers are not prepared for track "${trackId}"`);
    }
    return buffer;
  };

  const prepareBuffers = (): void => {
    if (buffers.size > 0) return;
    buffers.set('kick', createKickBuffer());
    buffers.set('snare', createSnareBuffer());
  };

  return {
    prepare: prepareBuffers,
    nowMs: () => context.currentTime * 1000,
    resume: async () => {
      await context.resume();
    },
    close: async () => {
      for (const voice of [...activeVoices]) {
        try {
          voice.stop();
        } catch {
          // A voice that already finished cannot be stopped again.
        }
      }
      activeVoices.clear();
      await context.close();
    },
    scheduleVoice: (event, whenMs): ScheduleOutcome => {
      const whenSeconds = whenMs / 1000;
      if (whenSeconds < context.currentTime) return 'skipped';
      const source = context.createBufferSource();
      source.buffer = bufferFor(event.trackId);
      source.connect(context.destination);
      source.onended = () => {
        activeVoices.delete(source);
      };
      if (whenSeconds < context.currentTime) {
        try {
          source.disconnect();
        } catch {
          // The source was never started; disconnecting is best effort.
        }
        return 'skipped';
      }
      source.start(whenSeconds);
      activeVoices.add(source);
      return 'scheduled';
    },
    stopAllVoices: () => {
      for (const voice of [...activeVoices]) {
        try {
          voice.stop();
        } catch {
          // A voice that already finished cannot be stopped again.
        }
      }
      activeVoices.clear();
    },
  };
}
