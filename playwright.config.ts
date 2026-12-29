import { defineConfig } from '@playwright/test';
import { normalizeBasePath } from './src/config/basePath';

const basePath = normalizeBasePath(process.env.EXPO_BASE_PATH);
const port = 4173;

export default defineConfig({
  testDir: './tests/e2e',
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}${basePath}`,
  },
  webServer: {
    command: 'node scripts/serve-web.ts',
    url: `http://127.0.0.1:${port}${basePath}`,
    reuseExistingServer: false,
    env: {
      EXPO_BASE_PATH: basePath,
      PORT: String(port),
    },
  },
});
