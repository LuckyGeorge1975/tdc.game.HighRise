import { defineConfig } from '@playwright/test';

const origin = 'http://127.0.0.1:4173';
const prefix = '/tdc.game.HighRise/';

export default defineConfig({
  testDir: './test',
  testMatch: '**/*.spec.js',
  use: {
    baseURL: origin + prefix,
    launchOptions: { executablePath: process.env.HIGHRISE_CHROMIUM || undefined },
  },
  webServer: {
    // dist/ immer frisch bauen, sonst laufen die Tests gegen einen veralteten Stand.
    command: 'npm run build && node scripts/serve.js --dist',
    env: { HOST: '127.0.0.1', PORT: '4173', BASE_PATH: prefix },
    url: origin + prefix,
  },
});
