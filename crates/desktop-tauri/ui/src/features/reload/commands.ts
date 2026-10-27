import type { Command } from '../../lib/keys/registry.ts';
import { reloadUi } from '../../lib/persist/reload.ts';

/** Paleta: recarga solo el webview (Ctrl+Shift+R); conserva vista, pestañas, borradores y scroll, y el puente sigue vivo. */
export function commands(): Command[] {
  return [{ id: 'ui.reload', title: 'Recargar interfaz', group: 'Vista', run: () => reloadUi() }];
}
