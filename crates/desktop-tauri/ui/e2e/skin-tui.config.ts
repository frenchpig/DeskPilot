/**
 * Configuración propia de la piel TUI: puerto distinto (las demás pieles se verifican en paralelo sobre 4173) y
 * servidor propio. `TUI_E2E=dev` sirve con Vite (iteración rápida); por defecto compila y sirve el build.
 */
import { defineConfig } from '@playwright/test';
import base from '../playwright.config.ts';

const PORT = Number(process.env.TUI_E2E_PORT ?? 4183);
const dev = process.env.TUI_E2E === 'dev';

export default defineConfig({
  ...base,
  testDir: '.',
  testMatch: 'skin-tui.spec.ts',
  outputDir: '../test-results/tui',
  use: { ...base.use, baseURL: `http://localhost:${PORT}` },
  webServer: {
    command: dev ? `pnpm exec vite --port ${PORT} --strictPort` : `pnpm build && pnpm exec vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: dev,
    timeout: 180_000,
  },
});
