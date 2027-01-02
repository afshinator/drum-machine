import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Share, Text, View } from 'react-native';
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
        return {
          committedFrontierMs: d.committedFrontierMs,
          anchorAudioMs: d.anchorAudioMs,
          playheadMs: engine.getPlayheadPositionMs(),
        };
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
  store.setDiagnostics(() => {
    const d = engine.getDiagnostics();
    return {
      committedFrontierMs: d.committedFrontierMs,
      anchorAudioMs: d.anchorAudioMs,
      playheadMs: engine.getPlayheadPositionMs(),
    };
  });
  store.recordTransition({
    kind: 'snapshot',
    at: Date.now(),
    positionMs: engine.getPlayheadPositionMs(),
    snapshot: engine.getSnapshot(),
  });
  return engine;
}

export function VerificationApp(): React.JSX.Element {
  const recordingStorage = useMemo<RecordingStorage>(() => createNativeRecordingStorage(), []);
  const evidenceStore = useMemo<EvidenceStore>(() => createEvidenceStore(), []);
  const [faultMessage, setFaultMessage] = useState<string | null>(null);
  const [faultActive, setFaultActive] = useState<'on' | 'off' | 'unknown'>('unknown');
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

  const onDocumentPublished = useMemo(
    () => (document: MusicalDocument, source: 'load' | 'edit') =>
      evidenceStore.recordDocumentPublication(document, source),
    [evidenceStore],
  );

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

  // Wire engine subscription to record transitions (with playhead position).
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const unsub = engine.subscribeTransport((snapshot) =>
      evidenceStore.recordTransition({
        kind: 'snapshot',
        at: Date.now(),
        positionMs: engine.getPlayheadPositionMs(),
        snapshot,
      }),
    );
    return () => {
      unsub();
    };
  }, [evidenceStore]);

  const buildIdentity = useMemo(() => {
    const constants = require('expo-constants').default as {
      expoConfig?: {
        name?: string;
        version?: string;
        android?: { package?: string };
      };
      platform?: string;
    };
    // Exact build SHA is inlined at build time (EXPO_PUBLIC_T7A_BUILD_COMMIT)
    // and recorded by the export/verify workflow; never fabricated here.
    const commit = process.env.EXPO_PUBLIC_T7A_BUILD_COMMIT ?? '';
    return {
      commit,
      packageName: constants.expoConfig?.android?.package ?? 'com.afshin.drummachine',
      versionName: constants.expoConfig?.version ?? '0.1.0',
      platform: constants.platform ?? 'android',
    } as { commit: string; packageName: string; versionName: string; platform: string };
  }, []);

  const runRef = useMemo(() => ({ id: `t7a-${Date.now()}` }), []);
  // Constant across exports; captured once at mount (F3.2).
  const runStartedAt = useMemo(() => Date.now(), []);
  // Stable, externally documented common test-run/phase id (F3.2), injected at
  // build time via EXPO_PUBLIC_T7A_PHASE; before/after-restart exports share it.
  const phaseId = process.env.EXPO_PUBLIC_T7A_PHASE ?? 't7a-phase';
  const serializeEvidence = (): VerificationEvidence =>
    createEvidenceDocument({
      store: evidenceStore,
      build: buildIdentity,
      runId: runRef.id,
      runStartedAt,
      phaseId,
      storage: {
        before: recordingStorage.lastLoadedPayload,
        after: recordingStorage.lastSavedPayload,
        calls: [...recordingStorage.calls, ...recordingStorage.faultCalls],
        faultActive,
      },
    });

  return (
    <View style={verificationStyles.container}>
      <PatternGrid
        storage={recordingStorage}
        createTransportEngine={createTransportEngine}
        onDocumentPublished={onDocumentPublished}
      />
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
          Fault active: {faultActive === 'on' ? 'yes' : faultActive === 'off' ? 'no' : 'unknown'} ·
          Requests: {evidenceStore.requests.length} · Outcomes: {evidenceStore.outcomes.length} ·
          Edits: {evidenceStore.edits.length} · Transitions: {evidenceStore.transitions.length} ·
          Errors:{evidenceStore.errors.length}
        </Text>
        <Pressable
          onPress={async () => {
            const evidence = serializeEvidence();
            try {
              await Share.share({
                message: JSON.stringify(evidence, null, 2),
                title: `T7A evidence ${evidence.run.id}`,
              });
            } catch (error) {
              setFaultMessage(error instanceof Error ? error.message : String(error));
            }
          }}
        >
          <Text style={verificationStyles.serialize}>Export full JSON evidence via Share</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}
