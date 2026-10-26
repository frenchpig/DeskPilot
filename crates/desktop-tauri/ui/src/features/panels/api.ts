/**
 * Punto de entrada de otras features a los diálogos del panel (F12 y Alt+W).
 *
 * Los diálogos los monta `SidePanel`, así que el panel lateral y la vista de chat tienen que estar visibles:
 * abrir uno los muestra si estaban ocultos.
 */
import { settings } from '../../lib/stores/index.ts';
import { dialogs } from './feed.svelte.ts';

function showChatWithPanel(): void {
  settings.view = 'chat';
  settings.sideOpen = true;
  settings.sideOpenNarrow = true;
}

/** Abre el historial del swarm (F12) de la sesión activa. */
export function openSwarmHistory(): void {
  showChatWithPanel();
  dialogs.swarm = true;
}

/** Abre el detalle de worktrees (Alt+W) del proyecto de la sesión activa. */
export function openWorktrees(): void {
  showChatWithPanel();
  dialogs.worktrees = true;
}
