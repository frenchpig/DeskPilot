# UI del escritorio (Fase 0: maquetas)

Vite + Svelte 5 (runes) + TypeScript. Las vistas se alimentan de fixtures con la forma de `SessionSnapshot` y `ChatItem`
(`src/mocks/`); la conexión real con el servicio llega en fases posteriores (`src/lib/ipc`, `src/lib/stores`).

## Comandos

| Comando | Qué hace |
|---|---|
| `pnpm dev` | servidor de desarrollo en el puerto 5173 |
| `pnpm build` / `pnpm budget` | build y comprobación de los 180 KB gzip de JS inicial |
| `pnpm test` | vitest: muelles, motor de movimiento, registro de pieles, contraste AA, lint de `transform`/`opacity`, markdown, fixtures, script anti-destello |
| `pnpm check` | `svelte-check` (usa TypeScript 6; `svelte-check` aún no soporta TS 7 sin tsgo) |
| `pnpm e2e` | Playwright (Chromium): capturas 4 pieles x 3 movimientos x 2 resoluciones, axe, virtualización, paleta, anti-destello |
| `node scripts/desktop/frame-probe.ts` (desde la raíz del repo) | p95 de coste de cuadro con streaming y scroll, y Long Animation Frames en reposo |

Si `PLAYWRIGHT_BROWSERS_PATH` apunta a una carpeta sin la revisión de Chromium que pide Playwright, `e2e/browser.ts`
busca el navegador en `~/.cache/ms-playwright`.

## Parámetros de URL de la maqueta

`?skin=crt|tui|glass|aero&motion=full|subtle|none&stream=live|frozen|off&view=chat|usage|appearance&q=1&palette=1&history=N`.
Con `skin` o `motion` en la URL no se persiste la preferencia. Capturas: `stream=frozen`.

## Estructura

- `src/styles/`: capas `reset, tokens, base, components, skin, effects`, movimiento y primitivas compartidas.
- `src/themes/<piel>/`: `manifest.ts` (registro por `import.meta.glob`), `tokens.css`, `skin.css` y, si existen,
  `effects.ts` cargado bajo demanda. Añadir una piel es añadir una carpeta y su id en `SKIN_ORDER`.
- `src/lib/motion/`: niveles, muelles compilados a `linear()` (plugin de `vite.config.ts`), FLIP.
- `src/lib/theme/`: preferencias, registro y utilidades de contraste.
- `src/lib/virtual/VirtualList.svelte`: lista virtualizada con `@tanstack/virtual-core`.
- `src/features/`: shell, chat, panels, palette y settings.

## Reglas

- Solo se animan `transform` y `opacity` (lo vigila `motion-lint.test.ts`).
- Los estilos de componentes van dentro de `@layer components`; las pieles solo tocan tokens y la capa `skin`.
- No hay `{@html}`: el markdown llega como AST.
- El script inline de `index.html` espeja la lógica de `prefs.svelte.ts` y `engine.ts`; un test lo compara.
