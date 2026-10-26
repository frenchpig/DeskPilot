import { MOD_ALT, MOD_CONTROL, MOD_SHIFT, type KeyEventLike } from './spec.ts';

/** Subconjunto de `KeyboardEvent` que usa el adaptador (permite probarlo sin DOM). */
export interface KeyboardLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

const NAMED: Record<string, string> = {
  Enter: 'enter', Escape: 'esc', Backspace: 'backspace', Delete: 'delete', Insert: 'insert', Home: 'home', End: 'end',
  PageUp: 'pageup', PageDown: 'pagedown', ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
};
const IGNORED = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Dead', 'Process', 'Unidentified']);

/**
 * Convierte un `KeyboardEvent` del navegador en un evento del mapa.
 *
 * Con Ctrl o Alt el carácter sale de `code` (`KeyW`, `Digit3`): en macOS y en algunas
 * disposiciones Alt+letra produce otro carácter en `key`.
 *
 * @param e evento del navegador.
 * @returns evento del mapa, o `null` para teclas que no cuentan (modificadores solos, IME).
 */
export function fromKeyboardEvent(e: KeyboardLike): KeyEventLike | null {
  if (IGNORED.has(e.key)) return null;
  const mods = (e.ctrlKey ? MOD_CONTROL : 0) | (e.altKey ? MOD_ALT : 0) | (e.shiftKey ? MOD_SHIFT : 0);
  if (e.key === 'Tab') return { code: e.shiftKey ? 'backtab' : 'tab', mods };
  const named = NAMED[e.key];
  if (named) return { code: named, mods };
  const fn = /^F(\d{1,2})$/.exec(e.key);
  if (fn) return { code: `f${Number(fn[1])}`, mods };
  if (e.key === ' ') return { code: ' ', mods };
  if ([...e.key].length !== 1) return null;
  if (mods & (MOD_CONTROL | MOD_ALT) && e.code) {
    const letter = /^Key([A-Z])$/.exec(e.code);
    if (letter) return { code: letter[1].toLowerCase(), mods };
    const digit = /^Digit(\d)$/.exec(e.code);
    if (digit) return { code: digit[1], mods };
  }
  return { code: e.key.toLowerCase(), mods };
}
