/** Recarga de la interfaz (solo el webview): el lado Rust y el puente siguen vivos. */
import { fromKeyboardEvent, type KeyboardLike } from '../keys/event.ts';
import { KeySpec } from '../keys/spec.ts';
import { rt } from '../stores/index.ts';
import { flushAll } from './flush.ts';

/** Atajo de recarga. Va aparte del mapa configurable porque debe funcionar aunque el servicio no responda. */
export const RELOAD_KEY = KeySpec.parse('ctrl+shift+r');

export interface ReloadDeps {
  /** Escribe lo pendiente (estado de la interfaz, borradores). */
  flush: () => void;
  /** Cierra el canal de sincronización de esta página. */
  stopSync: () => void;
  /** Recarga la página. */
  reload: () => void;
}

/**
 * Cierra el canal de sincronización de esta página (`sync_stop` en el núcleo). Sin runtime iniciado no hace nada.
 *
 * @returns `true` si había un runtime cuyo canal se cerró.
 */
export function closeSyncChannel(): boolean {
  try {
    rt().sync.dispose();
    return true;
  } catch {
    return false;
  }
}

const defaults: ReloadDeps = {
  flush: flushAll,
  stopSync: () => void closeSyncChannel(),
  reload: () => location.reload(),
};

/**
 * Recarga el webview conservando el estado: guarda lo pendiente, cierra el canal (`sync_stop`) para que el núcleo
 * no emita al canal huérfano, y recarga. La página nueva vuelve a llamar a `sync_start` y pide un snapshot completo.
 *
 * @param deps pasos de la recarga (se sustituyen en las pruebas).
 */
export function reloadUi(deps: ReloadDeps = defaults): void {
  deps.flush();
  deps.stopSync();
  deps.reload();
}

/**
 * Instala Ctrl+Shift+R. Debe instalarse antes que el teclado de la app: el mapa ignora `Shift` en `Ctrl+R`
 * (renombrar), así que este listener, en captura y primero, corta la propagación para que ese comando no se ejecute.
 *
 * @param target normalmente `window`.
 * @param reload acción a ejecutar (por defecto, `reloadUi`).
 * @returns función que lo desinstala.
 */
export function installReloadShortcut(
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>,
  reload: () => void = () => reloadUi(),
): () => void {
  const onKeyDown = (e: Event): void => {
    const ev = fromKeyboardEvent(e as unknown as KeyboardLike);
    if (!ev || !RELOAD_KEY.matches(ev)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    reload();
  };
  target.addEventListener('keydown', onKeyDown, { capture: true });
  return () => target.removeEventListener('keydown', onKeyDown, { capture: true });
}
