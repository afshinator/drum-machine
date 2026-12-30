import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { TransportEngine } from '../audio/transportEngine';
import type { MusicalDocument } from '../music/document';
import { playheadBeatFromPositionMs, projectPlayhead } from '../presentation/projection';
import { patternGridStyles } from './styles';

type PlayheadProps = {
  readonly transport: TransportEngine;
  readonly document: MusicalDocument;
};

export function Playhead({ transport, document }: PlayheadProps) {
  const [positionMs, setPositionMs] = useState(() => transport.getPlayheadPositionMs());

  useEffect(() => {
    setPositionMs(transport.getPlayheadPositionMs());
    return transport.subscribePlayhead(setPositionMs);
  }, [transport]);

  const beat = playheadBeatFromPositionMs(positionMs, document);
  const projection = projectPlayhead(beat, document);
  return (
    <View style={patternGridStyles.playheadTrack} testID="playhead-track">
      <View
        style={[patternGridStyles.playheadMarker, { left: `${projection.barProgress * 100}%` }]}
        testID="playhead-marker"
      />
    </View>
  );
}
