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
  extra: {
    eas: {
      projectId: '4d6704ab-3bd0-48a3-9e0b-8220816c3d03',
    },
  },
  web: { bundler: 'metro', output: 'single' },
  ...(basePath === '/' ? {} : { experiments: { baseUrl: basePath } }),
};

export default config;
