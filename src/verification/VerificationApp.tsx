import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { createTransportEngine, type TransportEngine } from '../audio/transportEngine';
import { createWebAudioBackend } from '../audio/webAudioBackend';
import type { MusicalDocument } from '../music/document';
import { PatternGrid } from '../ui/PatternGrid';
import { createRecordingBackend, type RecordingAudioBackend } from './recordingBackend';
import { createNativeRecordingStorage, type RecordingStorage } from './recordingStorage';

/**
 * Verify-only entry that renders the REAL production PatternGrid, driven by the
 * production transport engine whose audio backend is wrapped by a recording
 * proxy, and the production native SQLite adapter wrapped for observation and
 * real trigger-level fault injection. Not reachable from the production entry
 * point (index.ts / App.tsx); the production bundle never imports this module.
 */

function createRecordingTransportEngine(
  getDocument: () => MusicalDocument,
  recorder: RecordingAudioBackend,
): TransportEngine {
  const engine = createTransportEngine({
    createBackend: () => recorder,
    scheduler: {
      start(intervalMs: number, callback: () => void) {
        const handle = setInterval(callback, intervalMs);
        return () => clearInterval(handle);
      },
    },
    lookaheadMs: 250,
    wakeIntervalMs: 50,
    startupHeadroomMs: 100,
    getDocument,
  });
  recorder.setGetDocument(getDocument);
  recorder.setDiagnostics(() => {
    const d = engine.getDiagnostics();
    return { committedFrontierMs: d.committedFrontierMs, anchorAudioMs: d.anchorAudioMs };
  });
  return engine;
}

export function VerificationApp(): React.JSX.Element {
  const recordingStorage = useMemo<RecordingStorage>(() => createNativeRecordingStorage(), []);
  const [faultMessage, setFaultMessage] = useState<string | null>(null);
  const [, bump] = useState(0);

  const recorderRef = useRef<RecordingAudioBackend | null>(null);
  if (recorderRef.current === null) {
    recorderRef.current = createRecordingBackend(createWebAudioBackend());
  }
  const recorder = recorderRef.current;

  const createTransportEngine = useMemo(
    () =>
      (getDocument: () => MusicalDocument): TransportEngine =>
        createRecordingTransportEngine(getDocument, recorder),
    [recorder],
  );

  return (
    <View style={{ flex: 1, backgroundColor: '#1b1d23' }}>
      <PatternGrid storage={recordingStorage} createTransportEngine={createTransportEngine} />
      <ScrollView style={{ borderTopWidth: 1, borderTopColor: '#333', padding: 10 }}>
        <Text style={{ color: '#e4e4e4', fontWeight: '700' }}>T7A verification panel</Text>
        <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
          <Pressable
            onPress={async () => {
              const err = await recordingStorage.enableFault();
              setFaultMessage(err);
              bump((n) => n + 1);
            }}
          >
            <Text style={{ color: '#ff6b6b' }}>Fault ON (SQLite trigger)</Text>
          </Pressable>
          <Pressable
            onPress={async () => {
              const err = await recordingStorage.disableFault();
              setFaultMessage(err);
              bump((n) => n + 1);
            }}
          >
            <Text style={{ color: '#51cf66' }}>Fault OFF</Text>
          </Pressable>
        </View>
        {faultMessage ? (
          <Text style={{ color: '#ff8787' }}>Fault message: {faultMessage}</Text>
        ) : null}
        <Text style={{ color: '#e4e4e4' }}>
          Fault active: {recordingStorage.enabled() ? 'yes' : 'no'} · Storage calls:{' '}
          {recordingStorage.calls.length} · Requests: {recorder.requests.length} · Outcomes:{' '}
          {recorder.outcomes.length} · Edits: {recorder.edits.length} · Lifecycle:{' '}
          {recorder.lifecycle.length}
        </Text>
        <Pressable
          onPress={() => {
            const payload = JSON.stringify(
              {
                storageCalls: recordingStorage.calls,
                requests: recorder.requests,
                outcomes: recorder.outcomes,
                edits: recorder.edits,
                lifecycle: recorder.lifecycle,
              },
              null,
              2,
            );
            setFaultMessage(
              payload.length > 2000 ? `${payload.length} bytes — copy from debug/capture` : payload,
            );
            bump((n) => n + 1);
          }}
        >
          <Text style={{ color: '#74c0fc' }}>Serialize evidence</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}
