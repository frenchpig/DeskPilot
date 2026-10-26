import type { PersistOptions } from './controller.svelte.ts';

export { hydrateUi, type PersistOptions } from './controller.svelte.ts';
export { flushAll, onFlush } from './flush.ts';
export { installReloadShortcut, RELOAD_KEY, reloadUi } from './reload.ts';
export { loadUiState, parseUiState, saveUiState, UI_STATE_KEY, UI_STATE_VERSION, type ScrollAnchor, type StoredUiState, type UiState } from './state.ts';

/**
 * Empieza a guardar el estado de la interfaz y el scroll de cada conversación. El código de seguimiento se carga en
 * diferido (después de montar la app) para no pesar en el JS inicial.
 *
 * @param opts almacenamiento.
 * @returns función que lo detiene.
 */
export async function startPersist(opts: PersistOptions = {}): Promise<() => void> {
  const { startPersist: start } = await import('./track.svelte.ts');
  return start(opts);
}
