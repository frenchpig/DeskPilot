/**
 * Lógica de los límites de la cuenta (ventana de 5 horas y semana) y del contexto de la sesión.
 *
 * Funciones puras, sin DOM ni stores: las consumen la cabecera del panel (`HeaderBox`) y el medidor
 * de contexto (`ContextMeter`). Mantienen la regla de que sin dato no se inventa un porcentaje:
 * ventana de contexto 0 → `null`; ventana de uso ausente → no hay fila.
 */
import { windowRow, type WindowRow } from './calc.ts';
import type { LimitWindow, RateLimit } from './model.ts';

/** Ventanas de uso de la cuenta; `null` cuando el agente no las informa. */
export interface AccountLimits {
  five: LimitWindow | null;
  week: LimitWindow | null;
}

/** Parte de la lectura de `usage_get` de un agente que interesa aquí. */
export interface AccountUsage {
  five_hour?: LimitWindow | null;
  seven_day?: LimitWindow | null;
}

/** Porcentaje de la semana por encima del cual se avisa (estricto: 80 % no avisa, 81 % sí). */
export const WEEK_ALERT_PCT = 80;

/** Granularidad del reloj de los reinicios: se muestran en minutos, no hace falta repintar cada segundo. */
const CLOCK_STEP_SECS = 60;

/**
 * Elige los límites vigentes: los de los paneles de la sesión y, si faltan, los de `usage_get`.
 *
 * @param rateLimit límites informados por los paneles de la sesión (o `null`).
 * @param account lectura de uso del agente de la sesión (o `undefined` si no hay).
 * @returns las dos ventanas; `null` en las que ninguna fuente informa.
 */
export function resolveLimits(rateLimit: RateLimit | null | undefined, account?: AccountUsage | null): AccountLimits {
  if (rateLimit) return { five: rateLimit.five_hour, week: rateLimit.seven_day };
  return { five: account?.five_hour ?? null, week: account?.seven_day ?? null };
}

/**
 * Epoch en segundos redondeado al minuto, para repintar los reinicios solo cuando cambian los minutos.
 *
 * @param nowMs reloj en milisegundos.
 */
export function minuteSecs(nowMs: number): number {
  return Math.floor(nowMs / (CLOCK_STEP_SECS * 1000)) * CLOCK_STEP_SECS;
}

/**
 * Filas de las ventanas vigentes, semana primero. Una ventana ya reiniciada no tiene fila.
 *
 * @param limits ventanas de la cuenta.
 * @param now epoch actual en segundos.
 */
export function limitRows(limits: AccountLimits, now: number): WindowRow[] {
  const rows = [
    limits.week ? windowRow('week', limits.week, now) : null,
    limits.five ? windowRow('five', limits.five, now) : null,
  ];
  return rows.filter((row) => row !== null);
}

/**
 * Nota para cuando no hay filas que mostrar.
 *
 * @param limits ventanas de la cuenta.
 * @param rows filas ya calculadas con `limitRows`.
 * @returns texto, o cadena vacía si hay al menos una fila.
 */
export function limitsNote(limits: AccountLimits, rows: readonly WindowRow[]): string {
  if (!limits.week && !limits.five) return 'Aún no hay lectura de límites para este agente.';
  return rows.length === 0 ? 'La ventana se reinició: llega con el próximo mensaje.' : '';
}

/**
 * Uso de la semana en porcentaje entero cuando supera el aviso; si no hay ventana, ya se reinició
 * o no llega al umbral, `null`.
 *
 * @param limits ventanas de la cuenta.
 * @param now epoch actual en segundos.
 * @param threshold porcentaje estrictamente superado para avisar.
 */
export function weekAlert(limits: AccountLimits, now: number, threshold = WEEK_ALERT_PCT): number | null {
  const row = limits.week ? windowRow('week', limits.week, now) : null;
  if (!row) return null;
  const pct = Math.round(row.value * 100);
  return pct > threshold ? pct : null;
}

/**
 * Porcentaje de contexto usado (0..100, sin redondear). Sin ventana informada no hay porcentaje.
 *
 * @param tokens tokens en contexto.
 * @param window ventana del modelo; 0 o inválida = el agente no la informa.
 * @returns porcentaje, o `null` si no hay ventana.
 */
export function contextPct(tokens: number, window: number): number | null {
  if (!Number.isFinite(window) || window <= 0) return null;
  const used = Number.isFinite(tokens) && tokens > 0 ? tokens : 0;
  return Math.min(100, (used / window) * 100);
}
