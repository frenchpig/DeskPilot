import type { CmdName } from './config.ts';
import { fromKeyboardEvent, type KeyboardLike } from './event.ts';
import type { Keymap } from './keymap.ts';
import { KeySpec } from './spec.ts';

/**
 * Atajos que WebView2/Chromium se queda por su cuenta (ayuda, recargar, buscar, cerrar, DevTools...).
 * Se cancela su acción por defecto aunque la app no los use: la app es dueña del teclado.
 */
export const BROWSER_RESERVED: readonly KeySpec[] = ['f1', 'f5', 'f7', 'f12', 'ctrl+f', 'ctrl+r', 'ctrl+w'].map((k) => KeySpec.parse(k));

export interface KeyboardEventLike extends KeyboardLike {
  isComposing?: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

export interface DispatchOptions {
  keymap: () => Keymap;
  /** Ejecuta un comando; devolver `false` indica que no aplica ahora (el atajo igualmente se consume). */
  onCommand: (cmd: CmdName) => void | boolean;
  /** Va a la pestaña `index` (0-8). */
  onGoto: (index: number) => void;
  /** Mientras sea `true` (p. ej. paleta abierta) no se ejecutan comandos; solo se cancelan los reservados. */
  suspended?: () => boolean;
}

/**
 * Procesa una pulsación: ejecuta el comando del mapa, o cancela el atajo reservado del navegador.
 *
 * @param e evento de teclado.
 * @param opts mapa y manejadores.
 * @returns `true` si la tecla se consumió (se llamó a `preventDefault`).
 */
export function handleKeyDown(e: KeyboardEventLike, opts: DispatchOptions): boolean {
  if (e.isComposing) return false;
  const ev = fromKeyboardEvent(e);
  if (!ev) return false;
  const consume = (): true => {
    e.preventDefault();
    e.stopPropagation();
    return true;
  };
  if (opts.suspended?.()) return BROWSER_RESERVED.some((s) => s.matches(ev)) ? consume() : false;
  const keymap = opts.keymap();
  const cmd = keymap.cmd(ev);
  if (cmd) {
    opts.onCommand(cmd);
    return consume();
  }
  const tab = keymap.gotoTab(ev);
  if (tab !== null) {
    opts.onGoto(tab);
    return consume();
  }
  return BROWSER_RESERVED.some((s) => s.matches(ev)) ? consume() : false;
}

/**
 * Engancha el despachador a un objetivo de eventos (normalmente `window`).
 *
 * @param target objetivo con `addEventListener`.
 * @param opts mapa y manejadores.
 * @returns función que desengancha el listener.
 */
export function installKeymap(target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>, opts: DispatchOptions): () => void {
  const listener = (event: Event): void => {
    handleKeyDown(event as unknown as KeyboardEventLike, opts);
  };
  target.addEventListener('keydown', listener, { capture: true });
  return () => target.removeEventListener('keydown', listener, { capture: true });
}
