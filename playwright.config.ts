import { defineConfig, devices } from '@playwright/test';

const liveBuild = process.env.SIDEBYSLOT_TEST_LIVE_BUILD;
const port = liveBuild ? 4240 : 4239;
const url = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: liveBuild ? '**/tracked-live.spec.ts' : '**/reviewer.spec.ts',
  workers: 2,
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], baseURL: url, screenshot: 'only-on-failure',
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } },
  webServer: {
    command: `node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port ${port} --strictPort${liveBuild ? ` --outDir ${JSON.stringify(liveBuild)}` : ''}`,
    url,
    timeout: 20000,
  },
});
