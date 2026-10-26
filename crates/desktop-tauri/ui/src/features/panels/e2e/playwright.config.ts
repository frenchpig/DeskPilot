/**
 * Playwright de la feature de paneles: usa su propio puerto para no chocar con la vista previa de otras suites.
 * Se ejecuta con `pnpm exec playwright test -c src/features/panels/e2e/playwright.config.ts`.
 */
import { defineConfig } from '@playwright/test';
import { chromiumPath } from '../../../../e2e/browser.ts';
import { previewServer } from '../../../../e2e/server.ts';

const { baseURL, webServer } = previewServer(4176, '../../../..');

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  outputDir: '../../../../test-results/panels',
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: 3,
  reporter: [['list']],
  use: {
    baseURL,
    browserName: 'chromium',
    launchOptions: { executablePath: chromiumPath(), args: ['--force-color-profile=srgb'] },
  },
  webServer,
});
