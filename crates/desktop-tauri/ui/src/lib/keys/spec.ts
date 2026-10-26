/**
 * Combinaciones de teclas. Port de `KeySpec` (`src/keys.rs:57-142`).
 *
 * Una tecla se representa con una cadena: un único carácter para las teclas que escriben
 * (`'w'`, `' '`) y un nombre en minúsculas de al menos dos letras para las demás
 * (`'enter'`, `'f5'`, `'pageup'`, `'backtab'`). Así no hay ambigüedad entre ambos casos.
 */

export const MOD_CONTROL = 1;
export const MOD_ALT = 2;
export const MOD_SHIFT = 4;
const MOD_ALL = MOD_CONTROL | MOD_ALT | MOD_SHIFT;

/** Evento de teclado reducido a lo que necesita el mapa (equivale a `KeyEvent` de crossterm). */
export interface KeyEventLike {
  code: string;
  mods: number;
}

const NAMED: Record<string, string> = {
  enter: 'enter', esc: 'esc', escape: 'esc', tab: 'tab', backspace: 'backspace', delete: 'delete', del: 'delete',
  insert: 'insert', home: 'home', end: 'end', pageup: 'pageup', pgup: 'pageup', pagedown: 'pagedown', pgdn: 'pagedown',
  pgdown: 'pagedown', left: 'left', right: 'right', up: 'up', down: 'down', space: ' ',
};

/** Teclas que escriben texto: sin Ctrl ni Alt taparían el tecleo normal. */
const TYPES_TEXT = new Set(['enter', 'backspace', 'tab', 'esc', 'delete']);

function namedKey(name: string): string | null {
  const known = NAMED[name];
  if (known !== undefined) return known;
  const fn = /^f(\d+)$/.exec(name);
  // Igual que `parse::<u8>()` de Rust: si el número no cabe en u8 se trata como texto corriente.
  if (fn && Number(fn[1]) <= 255) {
    const n = Number(fn[1]);
    return n >= 1 && n <= 12 ? `f${n}` : null;
  }
  return [...name].length === 1 ? name : null;
}

function modifier(name: string): number | null {
  if (name === 'ctrl' || name === 'control') return MOD_CONTROL;
  if (name === 'alt' || name === 'meta') return MOD_ALT;
  if (name === 'shift') return MOD_SHIFT;
  return null;
}

const isChar = (code: string): boolean => [...code].length === 1;

/** Una combinación de teclas ya validada. */
export class KeySpec {
  private constructor(
    readonly code: string,
    readonly mods: number,
  ) {}

  /**
   * Interpreta `"ctrl+w"`, `"alt+pageup"`, `"f2"`...
   *
   * @param text combinación escrita en el config.
   * @returns la combinación.
   * @throws Error con el motivo legible si no es válida o taparía el tecleo normal.
   */
  static parse(text: string): KeySpec {
    const parts = text.trim().toLowerCase().split('+').map((p) => p.trim());
    const key = parts.at(-1) ?? '';
    let flags = 0;
    for (const m of parts.slice(0, -1)) {
      const flag = modifier(m);
      if (flag === null) throw new Error(`modificador desconocido '${m}' en '${text}'`);
      flags |= flag;
    }
    let code = namedKey(key);
    if (code === null) throw new Error(`tecla desconocida '${key}' en '${text}'`);
    // Los terminales (y el navegador) mandan Shift+Tab como BackTab, con o sin el modificador Shift.
    if (code === 'tab' && flags & MOD_SHIFT) {
      code = 'backtab';
      flags &= ~MOD_SHIFT;
    }
    const typesText = isChar(code) || TYPES_TEXT.has(code);
    if (typesText && !(flags & (MOD_CONTROL | MOD_ALT))) {
      throw new Error(`'${text}' taparía el tecleo normal: usa Ctrl o Alt, o una tecla F`);
    }
    return new KeySpec(code, flags);
  }

  /**
   * Si el evento es esta combinación (ignora `Shift` salvo que el atajo lo pida).
   *
   * @param key evento de teclado.
   */
  matches(key: KeyEventLike): boolean {
    const mask = this.mods & MOD_SHIFT ? MOD_ALL : MOD_ALL & ~MOD_SHIFT;
    const codeOk = isChar(this.code) && isChar(key.code) ? this.code.toLowerCase() === key.code.toLowerCase() : this.code === key.code;
    return codeOk && (key.mods & mask) === this.mods;
  }

  equals(other: KeySpec): boolean {
    return this.code === other.code && this.mods === other.mods;
  }

  /** Texto para el pie de pantalla: `Ctrl+W`, `F2`, `Alt+PgUp`. */
  label(): string {
    let out = '';
    for (const [flag, name] of [[MOD_CONTROL, 'Ctrl+'], [MOD_ALT, 'Alt+'], [MOD_SHIFT, 'Shift+']] as const) {
      if (this.mods & flag) out += name;
    }
    return out + codeLabel(this.code);
  }
}

const CODE_LABELS: Record<string, string> = {
  backtab: 'Shift+Tab', pageup: 'PgUp', pagedown: 'PgDn', ' ': 'Espacio', left: '←', right: '→', up: '↑', down: '↓',
  enter: 'Enter', esc: 'Esc', tab: 'Tab', backspace: 'Backspace', delete: 'Delete', insert: 'Insert', home: 'Home', end: 'End',
};

function codeLabel(code: string): string {
  if (/^f\d+$/.test(code)) return code.toUpperCase();
  if (isChar(code)) return CODE_LABELS[code] ?? code.toUpperCase();
  return CODE_LABELS[code] ?? code;
}

export { MOD_ALL };
