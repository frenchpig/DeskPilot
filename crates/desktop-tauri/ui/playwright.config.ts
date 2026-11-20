import { defineConfig } from '@playwright/test';
import { chromiumPath } from './e2e/browser.ts';
import { previewServer } from './e2e/server.ts';

const { baseURL, webServer } = previewServer(4173, '.');

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env.CI ? 4 : 2,
  reporter: [['list']],
  use: {
    baseURL,
    browserName: 'chromium',
    launchOptions: { executablePath: chromiumPath(), args: ['--force-color-profile=srgb'] },
  },
  webServer,
});
