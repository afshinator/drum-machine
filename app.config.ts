import type { ExpoConfig } from 'expo/config';
import { normalizeBasePath } from './src/config/basePath.ts';

const basePath = normalizeBasePath(process.env.EXPO_BASE_PATH);

const config: ExpoConfig = {
  name: 'Drum Machine',
  slug: 'drum-machine',
  version: '0.1.0',
  userInterfaceStyle: 'light',
  plugins: ['expo-sqlite'],
  android: {
    package: 'com.afshin.drummachine',
  },
  owner: 'afshinator',
  web: { bundler: 'metro', output: 'single' },
  ...(basePath === '/' ? {} : { experiments: { baseUrl: basePath } }),
};

export default config;
