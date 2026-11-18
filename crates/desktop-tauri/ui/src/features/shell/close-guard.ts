/**
 * Aviso al cerrar la ventana con sesiones trabajando. Cerrar con la X no pasaba por el diálogo de salir: ahora, si hay
 * turnos en marcha, la ventana no se cierra sola y se abre ese diálogo, que explica qué queda en marcha y pide confirmar.
 */
import type { SessionSummary } from '../../lib/types.ts';
import { sessions } from '../../lib/stores/index.ts';
import { dialogs } from './dialogs.svelte.ts';

/** `true` cuando la persona ya confirmó salir: la siguiente petición de cierre pasa sin avisar. */
let confirmed = false;

/**
 * Cuántas sesiones tienen un turno en marcha.
 *
 * @param list sesiones del servicio.
 */
export function workingCount(list: readonly Pick<SessionSummary, 'status'>[]): number {
  return list.filter((s) => s.status === 'busy').length;
}

/** Marca que la persona confirmó salir: el cierre que sigue no se frena. */
export function allowClose(): void {
  confirmed = true;
}

/** Vuelve a pedir confirmación (si el cierre confirmado no llegó a ocurrir). */
export function resetCloseGuard(): void {
  confirmed = false;
}

/**
 * Decide si una petición de cierre debe frenarse y, de ser así, abre el diálogo de salir.
 *
 * @param list sesiones del servicio.
 * @returns `true` si hay que impedir el cierre (hay turnos en marcha y aún no se confirmó).
 */
export function guardClose(list: readonly Pick<SessionSummary, 'status'>[]): boolean {
  if (confirmed || workingCount(list) === 0) return false;
  dialogs.open('quit');
  return true;
}

/**
 * Engancha el aviso a la petición de cierre de la ventana de Tauri. Fuera de la app de escritorio no hace nada.
 *
 * @returns función que quita el enganche.
 * @throws nunca: si Tauri no responde, la ventana se cierra como siempre.
 */
export async function installCloseGuard(): Promise<() => void> {
  if (!('__TAURI_INTERNALS__' in globalThis)) return () => {};
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    return await getCurrentWindow().onCloseRequested((event) => {
      if (guardClose(sessions.list)) event.preventDefault();
    });
  } catch {
    return () => {};
  }
}
