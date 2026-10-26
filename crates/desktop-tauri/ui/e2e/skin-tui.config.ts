/**
 * Configuración propia de la piel TUI (solo `skin-tui.spec.ts`): puerto distinto al de la suite principal para poder
 * verificar las dos a la vez con `PW_SKIP_BUILD=1`, y servidor propio que nunca reutiliza uno ajeno.
 */
import { defineConfig } from '@playwright/test';
import base from '../playwright.config.ts';
import { previewServer } from './server.ts';

const { baseURL, webServer } = previewServer(4183, '..');

export default defineConfig({
  ...base,
  testDir: '.',
  testMatch: 'skin-tui.spec.ts',
  outputDir: '../test-results/tui',
  use: { ...base.use, baseURL },
  webServer,
});
