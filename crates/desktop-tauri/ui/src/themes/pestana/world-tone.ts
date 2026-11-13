/**
 * Lógica pura del Mundo Pestana (sin three ni DOM): modo de una torre según sus banderas, tonos de pestaña y pantalla,
 * suavizado exponencial y nivel de los LED de «hilo» estilo Pulse de BeOS. Determinista y apta para pruebas.
 */
import { BE } from './world-palette.ts';

/** Modo visual de una ventana-torre; el orden de la lista es su prioridad. */
export type TowerMode = 'error' | 'waiting' | 'working' | 'ended' | 'active' | 'idle';

/** Banderas de estado de una torre (las que da `TowerPulse` más «terminada»). */
export interface ModeFlags {
  working: boolean;
  waiting: boolean;
  broken: boolean;
  ended: boolean;
  active: boolean;
}

/** Color de la pestaña de título por modo (amarilla activa, pálida inactiva, menta al terminar, roja en fallo). */
export const TAB_COLOR: Readonly<Record<TowerMode, number>> = {
  error: BE.red,
  waiting: 0xffb21e,
  working: BE.yellow,
  ended: BE.mint,
  active: BE.yellow,
  idle: BE.tabIdle,
};

/** Tinte del área de cliente de la ventana por modo (multiplica una textura blanca). */
export const SCREEN_COLOR: Readonly<Record<TowerMode, number>> = {
  error: 0xffc9c2,
  waiting: 0xfff3c4,
  working: 0xffffff,
  ended: 0xe4faf0,
  active: 0xffffff,
  idle: 0xe8e8e8,
};

/**
 * Resuelve el modo visual de una torre.
 *
 * @param f banderas de estado.
 * @returns el modo de mayor prioridad: error, espera, trabajo, terminada, activa o reposo.
 */
export function towerMode(f: ModeFlags): TowerMode {
  if (f.broken) return 'error';
  if (f.waiting) return 'waiting';
  if (f.working) return 'working';
  if (f.ended) return 'ended';
  return f.active ? 'active' : 'idle';
}

/**
 * Acerca un valor a su objetivo con suavizado exponencial independiente del fotograma.
 *
 * @param cur valor actual.
 * @param target objetivo.
 * @param dt segundos desde el fotograma anterior.
 * @param rate velocidad (1/s); mayor es más rápido.
 * @returns el nuevo valor.
 */
export function approach(cur: number, target: number, dt: number, rate: number): number {
  return cur + (target - cur) * (1 - Math.exp(-Math.max(0, dt) * rate));
}

/**
 * Nivel (0 a 1) de la columna `i` de `n` de un medidor de hilos: ondas desfasadas al trabajar, un latido al estar en
 * reposo y todo al máximo y quieto en fallo.
 *
 * @param i índice de la columna.
 * @param n número de columnas.
 * @param t reloj en segundos.
 * @param mode modo visual de la torre.
 * @returns nivel normalizado.
 */
export function threadLevel(i: number, n: number, t: number, mode: TowerMode): number {
  if (mode === 'error') return 1;
  const phase = (i / Math.max(1, n)) * 6.28;
  if (mode === 'working') return 0.5 + 0.5 * Math.sin(t * 7 + phase * 2.3) * Math.cos(t * 3.1 + phase);
  if (mode === 'waiting') return Math.sin(t * 5) > 0 ? 0.55 : 0.1;
  const beat = 0.5 + 0.5 * Math.sin(t * 1.6 - phase);
  return mode === 'idle' ? 0.08 + 0.06 * beat : 0.14 + 0.18 * beat;
}

/**
 * Celdas encendidas de una columna de LED.
 *
 * @param level nivel 0 a 1.
 * @param cells celdas de la columna.
 * @returns entero entre 0 y `cells`.
 */
export function litCells(level: number, cells: number): number {
  return Math.max(0, Math.min(cells, Math.round(level * cells)));
}

/**
 * Color de la celda `row` de una columna de LED: verde abajo, ámbar arriba y rojo en el último tercio; todo rojo en fallo.
 *
 * @param row celda (0 es la de abajo).
 * @param rows celdas de la columna.
 * @param error ¿hay fallo?
 * @returns color hexadecimal.
 */
export function ledColor(row: number, rows: number, error: boolean): number {
  if (error) return BE.ledErr;
  const u = rows <= 1 ? 0 : row / (rows - 1);
  if (u > 0.78) return BE.ledErr;
  return u > 0.52 ? BE.ledWarn : BE.ledOn;
}

/**
 * Pseudoaleatorio determinista en [0, 1).
 *
 * @param i semilla numérica.
 * @returns valor reproducible para la misma semilla.
 */
export function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}
