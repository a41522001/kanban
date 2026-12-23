import { defineConfig, devices } from '@playwright/test';

if (process.env.E2E_ENV !== 'true') throw new Error('請從專案根目錄執行 pnpm test:board:e2e');

const baseURL = 'http://127.0.0.1:41839';
const api = 'http://127.0.0.1:41840';
const vite = 'node node_modules/vite/bin/vite.js';
const output = 'node_modules/.cache/board-e2e';

export default defineConfig({
  testDir: './e2e/real',
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report/board' }]],
  outputDir: 'test-results/board',
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    locale: 'zh-TW',
    actionTimeout: 15_000,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node test/board/dist/main.js',
      cwd: '../backend',
      url: api + '/health',
      env: { PORT: '41840', FRONTEND_URL: baseURL },
    },
    {
      // Use a fixed build so HMR cannot reload either collaborator during a test.
      command:
        `${vite} build --outDir ${output} && ` +
        `${vite} preview --outDir ${output} --host 127.0.0.1 --port 41839 --strictPort`,
      timeout: 120_000,
      url: baseURL,
      env: { VITE_API_URL: api + '/v1/api', VITE_SOCKET_URL: api },
    },
  ],
});
