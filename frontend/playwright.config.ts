import process from 'node:process';
import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://127.0.0.1:41827';

export default defineConfig({
  testDir: './e2e',
  testIgnore: '**/real/**',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [['html', { open: 'never' }]],
  use: { baseURL, trace: 'on-first-retry' },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    { name: 'webkit', use: devices['Desktop Safari'] },
  ],
  webServer: {
    command: 'node ./node_modules/vite/bin/vite.js --host 127.0.0.1 --port 41827 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
    env: { VITE_API_URL: '/v1/api', VITE_SOCKET_URL: baseURL, VITE_DONATIONS_ENABLED: 'false' },
  },
});
