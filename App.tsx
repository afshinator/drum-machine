import { useState } from 'react';
import { createPlatformProjectStorage } from './src/storage/platformProjectStorage';
import type { ProjectStoragePort } from './src/storage/projectStoragePort';
import { PatternGrid } from './src/ui/PatternGrid';

type AppProps = {
  readonly storage?: ProjectStoragePort;
  readonly [key: string]: unknown;
};

export default function App({ storage }: AppProps) {
  const [resolvedStorage] = useState<ProjectStoragePort>(
    () => storage ?? createPlatformProjectStorage(),
  );
  return <PatternGrid storage={resolvedStorage} />;
}
