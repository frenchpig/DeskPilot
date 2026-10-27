import { flushSync } from 'svelte';
import { prefs, settings } from './index.ts';
import type { View } from './settings.svelte.ts';

/**
 * Cambia de vista con View Transition según el movimiento efectivo.
 * `flushSync` deja el DOM actualizado dentro del callback de la transición.
 *
 * @param view vista destino.
 * @returns promesa que se resuelve cuando el DOM ya cambió.
 */
export function goToView(view: View): Promise<void> {
  if (view === settings.view) return Promise.resolve();
  return prefs.switchView(() => flushSync(() => { settings.view = view; }));
}
