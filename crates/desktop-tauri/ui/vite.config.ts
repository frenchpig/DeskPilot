/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { springsCss } from './src/lib/motion/springs.ts';

const SPRINGS_ID = 'virtual:springs.css';
const RESOLVED = '\0' + SPRINGS_ID;

/** Compila los muelles a `linear()` en build y los expone como módulo CSS virtual. */
function springsPlugin(): Plugin {
  return {
    name: 'at-springs',
    resolveId: (id) => (id === SPRINGS_ID ? RESOLVED : null),
    load: (id) => (id === RESOLVED ? springsCss() : null),
  };
}

/**
 * Antepone la declaración del orden de capas (la de `src/styles/main.css`) a cada CSS emitido.
 *
 * Sin `<style>` en línea en index.html (Tauri le inyectaría un nonce que anula `'unsafe-inline'`), el orden de capas
 * lo fija la primera hoja que el webview aplica; Vite enlaza antes las hojas de los chunks precargados que la del
 * punto de entrada, y el minificador reduce la declaración a las capas sin bloque. Repetirla es inocuo y evita que
 * una hoja con `@layer tokens {…}` llegue primero y deje `reset` por encima de `components`.
 *
 * @returns plugin de Vite (solo `build`).
 * @throws Error si main.css no empieza por una declaración `@layer a, b, …;`.
 */
function layerOrderPlugin(): Plugin {
  return {
    name: 'at-layer-order',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const main = readFileSync(resolve(import.meta.dirname, 'src/styles/main.css'), 'utf8');
      const order = /^@layer [a-z-]+(?:\s*,\s*[a-z-]+)+\s*;/m.exec(main)?.[0];
      if (!order) throw new Error('src/styles/main.css debe declarar el orden de capas (@layer a, b, …;)');
      const compact = order.replace(/\s+/g, ' ').replace(/ ?, ?/g, ',').replace(' ;', ';');
      for (const [name, asset] of Object.entries(bundle)) {
        if (asset.type === 'asset' && name.endsWith('.css') && typeof asset.source === 'string') asset.source = compact + asset.source;
      }
    },
  };
}

export default defineConfig({
  plugins: [springsPlugin(), svelte(), layerOrderPlugin()],
  // `cssTarget` por debajo de Chrome 120 / Safari 17.2 hace que lightningcss aplane el CSS nesting de las pieles
  // (las pieles se escriben con `&` anidado; así el build no depende del soporte nativo del webview).
  build: { target: 'es2022', cssTarget: ['chrome110', 'safari16'], sourcemap: false },
  server: { port: 5173, strictPort: true },
  // Svelte debe resolverse con la condición `browser` también en los tests (si no, `flushSync` es un no-op).
  resolve: process.env.VITEST ? { conditions: ['browser'] } : undefined,
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Los CSS de piel se importan con `?inline` (cadenas que `loadSkin` inyecta): vitest los procesa solo en ese caso.
    css: { include: /[?&]inline\b/ },
    coverage: {
      provider: 'v8',
      include: ['src/lib/**/*.ts'],
      // Los componentes .svelte de lib/ (VirtualList, Markdown...) se verifican con Playwright; el Worker es solo cableado.
      // persist/controller y persist/scroll dependen del DOM real y del scroll: los cubre e2e/persist.spec.ts.
      exclude: ['src/lib/**/*.test.ts', 'src/lib/**/*.worker.ts', 'src/lib/persist/controller.svelte.ts', 'src/lib/persist/scroll.ts', 'src/lib/ipc/gen/**', 'src/lib/types.ts', 'src/lib/ipc/types.ts', 'src/lib/theme/types.ts'],
      reporter: ['text-summary', 'text'],
      thresholds: { lines: 90, functions: 90, statements: 90, branches: 90 },
    },
  },
});
