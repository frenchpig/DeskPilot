/**
 * Reloj compartido del Mundo TUI. La escena no ofrece un gancho por fotograma para el shell ni los marcos de
 * proyecto, así que `createTuiFx` (que sí se llama cada fotograma) publica aquí el tiempo y el estado, y ejecuta
 * las animaciones registradas por `buildTuiShell` / `buildTuiProjectFrame`.
 */

/** Estado del mundo en el fotograma actual. */
export interface TuiLive {
  /** Segundos desde el inicio de la escena. */
  t: number;
  dt: number;
  /** Reposo (`prefers-reduced-motion`): sin movimiento. */
  calm: boolean;
  /** Fallo suavizado de 0 a 1. */
  error: number;
  /** Torres ocupadas normalizadas a 0–1. */
  busy: number;
}

/** Animación registrada: se llama cada fotograma con el reloj. */
export type TuiAnim = (l: TuiLive) => void;

export const tuiLive: TuiLive = { t: 0, dt: 0, calm: false, error: 0, busy: 0 };

const anims: TuiAnim[] = [];

/** Descarta las animaciones del árbol anterior (se llama al reconstruir el shell). */
export function resetTuiAnims(): void {
  anims.length = 0;
}

/** Registra una animación del árbol actual. */
export function addTuiAnim(fn: TuiAnim): void {
  anims.push(fn);
}

/**
 * Publica el reloj del fotograma y ejecuta las animaciones registradas.
 *
 * @param dt segundos del fotograma.
 * @param t segundos acumulados.
 * @param calm reposo activo.
 * @param error fallo suavizado (0–1).
 * @param busy torres ocupadas normalizadas (0–1).
 */
export function tickTuiLive(dt: number, t: number, calm: boolean, error: number, busy: number): void {
  tuiLive.dt = dt;
  tuiLive.t = t;
  tuiLive.calm = calm;
  tuiLive.error = error;
  tuiLive.busy = busy;
  for (let i = 0; i < anims.length; i += 1) anims[i](tuiLive);
}

/** Cursor parpadeante: visible en la mitad de cada ciclo (siempre visible en reposo). */
export function blinkOn(t: number, calm: boolean, rate = 1.4): boolean {
  return calm || Math.floor(t * rate) % 2 === 0;
}
