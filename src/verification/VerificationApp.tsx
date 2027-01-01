import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import {
  DEFAULT_LOOKAHEAD_MS,
  DEFAULT_STARTUP_HEADROOM_MS,
  DEFAULT_WAKE_INTERVAL_MS,
} from '../audio/platformTransportEngine';
import { createTransportEngine, type TransportEngine } from '../audio/transportEngine';
import { createWebAudioBackend } from '../audio/webAudioBackend';
import type { MusicalDocument } from '../music/document';
import { PatternGrid } from '../ui/PatternGrid';
import { verificationStyles } from '../ui/styles';
import { createEvidenceDocument } from './evidenceExport';
import type { VerificationEvidence } from './evidenceTypes';
import {
  createEvidenceStore,
  createRecordingBackend,
  type EvidenceStore,
} from './recordingBackend';
import { createNativeRecordingStorage, type RecordingStorage } from './recordingStorage';

/**
 * Verify-only entry that renders the REAL production PatternGrid, driven by the
 * production transport engine whose audio backend wrapper records a fresh
 * production backend per request into a shared evidence store (F2), and the
 * production native SQLite adapter wrapped for real trigger-level fault
 * injection. Not reachable from the production entry point.
 */

function createRecordingTransportEngine(
  getDocument: () => MusicalDocument,
  store: EvidenceStore,
): TransportEngine {
  const engine = createTransportEngine({
    // Fresh production backend per request; shared evidence store (F2).
    createBackend: () =>
      createRecordingBackend(createWebAudioBackend(), store, getDocument, () => {
        const d = engine.getDiagnostics();
        return { committedFrontierMs: d.committedFrontierMs, anchorAudioMs: d.anchorAudioMs };
      }),
    scheduler: {
      start(intervalMs: number, callback: () => void) {
        const handle = setInterval(callback, intervalMs);
        return () => clearInterval(handle);
      },
    },
    lookaheadMs: DEFAULT_LOOKAHEAD_MS,
    wakeIntervalMs: DEFAULT_WAKE_INTERVAL_MS,
    startupHeadroomMs: DEFAULT_STARTUP_HEADROOM_MS,
    getDocument,
  });
  store.setGetDocument(getDocument);
  store.recordTransition({ kind: 'snapshot', at: Date.now(), snapshot: engine.getSnapshot() });
  return engine;
}

export function VerificationApp(): React.JSX.Element {
  const recordingStorage = useMemo<RecordingStorage>(() => createNativeRecordingStorage(), []);
  const evidenceStore = useMemo<EvidenceStore>(() => createEvidenceStore(), []);
  const [faultMessage, setFaultMessage] = useState<string | null>(null);
  const [faultActive, setFaultActive] = useState<boolean>(false);
  const [, bump] = useState(0);
  const engineRef = useRef<TransportEngine | null>(null);

  // Derive fault status from the actual database (F4).
  useEffect(() => {
    let cancelled = false;
    void recordingStorage.enabled().then((active) => {
      if (!cancelled) setFaultActive(active);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- until stored fault status stabilizes
  }, [recordingStorage]);

  const refreshFault = async (): Promise<void> => {
    setFaultActive(await recordingStorage.enabled());
    bump((n) => n + 1);
  };

  const createTransportEngine = useMemo(
    () =>
      (getDocument: () => MusicalDocument): TransportEngine => {
        const engine = createRecordingTransportEngine(getDocument, evidenceStore);
        engineRef.current = engine;
        // Record actual transport transitions from the engine subscription.
        return engine;
      },
    [evidenceStore],
  );

  // Wire engine subscription to record transitions.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const unsub = engine.subscribeTransport((snapshot) =>
      evidenceStore.recordTransition({ kind: 'snapshot', at: Date.now(), snapshot }),
    );
    return () => {
      unsub();
    };
  }, [evidenceStore]);

  const buildIdentity = useMemo(
    () => ({
      commit: 'local-verify',
      packageName: 'com.afshin.drummachine',
      versionName: '0.1.0',
      platform: 'android',
    }),
    [],
  );

  const runId = useMemo(() => `t7a-${Date.now()}`, []);
  const serializeEvidence = (): VerificationEvidence =>
    createEvidenceDocument({
      store: evidenceStore,
      build: buildIdentity,
      runId,
      storage: {
        before: recordingStorage.lastLoadedPayload,
        after: recordingStorage.lastSavedPayload,
        calls: recordingStorage.calls,
        faultActive,
      },
    });

  return (
    <View style={verificationStyles.container}>
      <PatternGrid storage={recordingStorage} createTransportEngine={createTransportEngine} />
      <ScrollView style={verificationStyles.panel}>
        <Text style={verificationStyles.panelTitle}>T7A verification panel</Text>
        <View style={verificationStyles.row}>
          <Pressable
            onPress={async () => {
              const err = await recordingStorage.enableFault();
              setFaultMessage(err);
              await refreshFault();
            }}
          >
            <Text style={verificationStyles.faultOnText}>Fault ON (SQLite trigger)</Text>
          </Pressable>
          <Pressable
            onPress={async () => {
              const err = await recordingStorage.disableFault();
              setFaultMessage(err);
              await refreshFault();
            }}
          >
            <Text style={verificationStyles.faultOffText}>Fault OFF</Text>
          </Pressable>
        </View>
        {faultMessage ? <Text style={verificationStyles.message}>{faultMessage}</Text> : null}
        <Text style={verificationStyles.status}>
          Fault active: {faultActive ? 'yes' : 'no'} · Requests: {evidenceStore.requests.length} ·
          Outcomes: {evidenceStore.outcomes.length} · Edits: {evidenceStore.edits.length} ·
          Transitions: {evidenceStore.transitions.length} · Errors:{evidenceStore.errors.length}
        </Text>
        <Pressable
          onPress={() => {
            setFaultMessage(JSON.stringify(serializeEvidence(), null, 2));
            bump((n) => n + 1);
          }}
        >
          <Text style={verificationStyles.serialize}>Serialize evidence</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}
