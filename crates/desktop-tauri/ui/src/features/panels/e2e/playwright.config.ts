/**
 * Playwright de la feature de paneles: usa su propio puerto para no chocar con la vista previa de otras fases.
 * Se ejecuta con `pnpm exec playwright test -c src/features/panels/e2e/playwright.config.ts`.
 */
import { defineConfig } from '@playwright/test';
import { chromiumPath } from '../../../../e2e/browser.ts';

const PORT = 4176;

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
    baseURL: `http://localhost:${PORT}`,
    browserName: 'chromium',
    launchOptions: { executablePath: chromiumPath(), args: ['--force-color-profile=srgb'] },
  },
  webServer: {
    command: `pnpm build && pnpm exec vite preview --port ${PORT} --strictPort`,
    cwd: '../../../..',
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
