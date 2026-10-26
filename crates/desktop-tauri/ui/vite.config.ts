/// <reference types="vitest/config" />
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

export default defineConfig({
  plugins: [springsPlugin(), svelte()],
  build: { target: "es2022", sourcemap: false },
  server: { port: 5173, strictPort: true },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
