/**
 * Ventanas de uso de la cuenta (5 horas y semana): ritmo y texto de reinicio. Vive aparte de `calc.ts` para que la
 * barra de estado, que solo necesita esto, no arrastre al JS inicial el resto de los cálculos de las cajas.
 * `calc.ts` lo reexporta, así que el resto del código sigue importando de allí.
 */
import type { GaugeMark } from './model.ts';

/** Duración de la ventana de 5 horas y de la semanal, en segundos. */
export const FIVE_HOURS_SECS = 5 * 3600;
export const WEEK_SECS = 7 * 86_400;
/** Desvío del ritmo (puntos porcentuales) que no cuenta como adelanto ni atraso. */
export const PACE_SLACK = 5;

/**
 * Tiempo hasta un reinicio: `ya`, `12 min`, `3 h 10 min`, `2 d 5 h`.
 *
 * @param secs segundos que faltan.
 */
export function until(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  if (s < 60) return 'ya';
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  return `${Math.floor(s / 86_400)} d ${Math.floor((s % 86_400) / 3600)} h`;
}

/**
 * Porcentaje de una ventana de uso que ya transcurrió.
 *
 * @param windowSecs duración total (5 h, 7 d).
 * @param resetsAt epoch del reinicio (0 = desconocido).
 * @param now epoch actual en segundos.
 * @returns 0..100, o `null` si el reinicio es desconocido o ya pasó.
 */
export function elapsedPct(windowSecs: number, resetsAt: number, now: number): number | null {
  if (resetsAt <= 0 || now >= resetsAt || windowSecs <= 0) return null;
  const left = Math.min(resetsAt - now, windowSecs);
  return (1 - left / windowSecs) * 100;
}

export type PaceTone = 'over' | 'under' | 'even';

/**
 * Compara lo usado con lo que tocaría a ritmo parejo.
 *
 * @param usedPct porcentaje usado.
 * @param elapsed porcentaje de la ventana transcurrido.
 * @returns desvío en puntos, su tono y el texto.
 */
export function pace(usedPct: number, elapsed: number): { delta: number; tone: PaceTone; text: string } {
  const delta = usedPct - elapsed;
  const sign = delta > 0 ? '+' : delta < 0 ? '−' : '';
  const n = Math.abs(Math.round(delta));
  if (delta > PACE_SLACK) return { delta, tone: 'over', text: `${sign}${n} % sobre ritmo` };
  if (delta < -PACE_SLACK) return { delta, tone: 'under', text: `${sign}${n} % bajo ritmo` };
  return { delta, tone: 'even', text: 'a ritmo' };
}

export interface WindowRow {
  key: 'five' | 'week';
  label: string;
  /** Utilización 0..1. */
  value: number;
  marks: GaugeMark[];
  /** Reinicio y desvío del ritmo, listos para mostrar. */
  detail: string;
}

const WINDOWS = {
  five: { label: 'Ventana de 5 horas', secs: FIVE_HOURS_SECS },
  week: { label: 'Semana', secs: WEEK_SECS },
} as const;

/**
 * Fila de una ventana de uso con su marca de ritmo y el texto de reinicio.
 *
 * Pasado el reinicio el porcentaje guardado ya no vale (`usage_rows` de `boxes.rs`): devuelve `null`.
 *
 * @param key `five` o `week`.
 * @param w ventana (0..1 y epoch de reinicio).
 * @param now epoch actual en segundos.
 */
export function windowRow(key: 'five' | 'week', w: { utilization: number; resets_at: number }, now: number): WindowRow | null {
  if (w.resets_at > 0 && now >= w.resets_at) return null;
  const { label, secs } = WINDOWS[key];
  const done = elapsedPct(secs, w.resets_at, now);
  const left = w.resets_at - now;
  const parts = w.resets_at <= 0 ? [] : left < 60 ? ['Se renueva en menos de 1 min'] : [`Se renueva en ${until(left)}`];
  const marks: GaugeMark[] = [];
  if (done !== null) {
    const p = pace(w.utilization * 100, done);
    parts.push(p.text);
    marks.push({ at: done / 100, kind: 'pace', label: `Ritmo parejo: ${Math.round(done)} % de la ventana` });
  }
  return { key, label, value: w.utilization, marks, detail: parts.join(' · ') };
}
