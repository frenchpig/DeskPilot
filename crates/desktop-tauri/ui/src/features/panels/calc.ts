/**
 * Cálculos puros de las cajas: formatos cortos, ritmo de las ventanas de uso, sparklines, franja temporal
 * y diagrama de Gantt. Port de `insights.rs`, `ui/gauge.rs` y `ui/swarm.rs`.
 */
import type { ActionKind, GaugeMark, LogEntry, Phase, SwarmAgent } from './model.ts';

/** Duración de la ventana de 5 horas y de la semanal, en segundos. */
export const FIVE_HOURS_SECS = 5 * 3600;
export const WEEK_SECS = 7 * 86_400;
/** Desvío del ritmo (puntos porcentuales) que no cuenta como adelanto ni atraso. */
export const PACE_SLACK = 5;
/** Umbrales por defecto de la barra de contexto (`ui.context_warn_pct` y `ui.context_hot_pct`). */
export const CONTEXT_WARN_PCT = 70;
export const CONTEXT_HOT_PCT = 85;
/** Segundos que cubre la franja temporal de ACTIVIDAD y tiempo que un evento del log se destaca. */
export const TIMELINE_SECS = 60;
export const FRESH_MS = 2500;
/** Niveles de las sparklines y de la franja (de 0 a 7). */
export const LEVELS = 8;

/**
 * Tokens abreviados: `950`, `12,3k`, `120k`, `1,2M`.
 *
 * @param tokens cantidad.
 */
export function shortTokens(tokens: number): string {
  const n = Math.max(0, Math.round(tokens));
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace('.', ',')}M`;
  if (n >= 100_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace('.', ',')}k`;
  return String(n);
}

/**
 * Costo en dólares con coma decimal: `$0,417`.
 *
 * @param amount USD.
 * @param digits decimales.
 */
export function usd(amount: number, digits = 3): string {
  return `$${amount.toFixed(digits).replace('.', ',')}`;
}

/**
 * Duración corta: `45s` o `3m12s`.
 *
 * @param secs segundos.
 */
export function elapsed(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s`;
}

/**
 * Duración larga: `45s`, `12m`, `2h05m`.
 *
 * @param ms milisegundos.
 */
export function longElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms));
  const minutes = Math.floor(total / 60_000);
  if (minutes === 0) return `${Math.floor(total / 1000)}s`;
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}m`;
}

/**
 * Acorta una ruta: el home pasa a `~` y, si sigue larga, deja los últimos segmentos.
 *
 * @param path ruta absoluta.
 * @param keep segmentos que se conservan.
 */
export function shortPath(path: string, keep = 3): string {
  const home = path.match(/^\/home\/[^/]+|^\/Users\/[^/]+/)?.[0];
  const swapped = home ? `~${path.slice(home.length)}` : path;
  const parts = swapped.split('/').filter(Boolean);
  return parts.length <= keep ? swapped : `…/${parts.slice(-keep).join('/')}`;
}

/**
 * Último segmento de una ruta.
 *
 * @param path ruta con `/` o `\`.
 */
export function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/**
 * Tiempo relativo corto: `ahora`, `12m`, `3h`, `5d`.
 *
 * @param secs segundos transcurridos.
 */
export function ago(secs: number): string {
  const s = Math.max(0, secs);
  if (s < 60) return 'ahora';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  return s < 86_400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86_400)}d`;
}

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

/**
 * Nivel de aviso del contexto según los umbrales.
 *
 * @param pct porcentaje 0..100.
 */
export function contextTone(pct: number): 'ok' | 'warn' | 'danger' {
  return pct >= CONTEXT_HOT_PCT ? 'danger' : pct >= CONTEXT_WARN_PCT ? 'warn' : 'ok';
}

/**
 * Niveles 0..7 de una serie escalada a su máximo (como `gauge::spark`).
 *
 * @param values serie.
 * @returns un nivel por valor; todos 0 si el máximo no es positivo.
 */
export function sparkLevels(values: readonly number[]): number[] {
  const max = values.reduce((m, v) => Math.max(m, v), 0);
  if (max <= 0) return values.map(() => 0);
  return values.map((v) => Math.min(LEVELS - 1, Math.max(0, Math.round((v / max) * (LEVELS - 1)))));
}

export interface TimelineCell { level: number; kind: ActionKind | null; count: number }

/**
 * Franja temporal de acciones recientes: una celda por tramo, altura por cantidad y clase más frecuente.
 *
 * Con edad en cada evento (`at_ms` de `panel_data_v2` o el `age_ms` antiguo) se reparte el último minuto; sin ella
 * cada celda es un evento, los más recientes a la derecha.
 *
 * @param log eventos, el más reciente al final.
 * @param width celdas.
 * @param spanMs tiempo que cubre la franja.
 * @param now reloj (epoch ms) para envejecer los eventos con marca absoluta (`atMs`).
 */
export function timeline(log: readonly LogEntry[], width: number, spanMs = TIMELINE_SECS * 1000, now?: number): { cells: TimelineCell[]; timed: boolean } {
  const cells = Array.from({ length: width }, () => new Map<ActionKind, number>());
  const timed = log.length > 0 && log.every((e) => e.ageMs !== null);
  if (timed) {
    const bucket = spanMs / width;
    for (const e of log) {
      // Con marca absoluta y reloj la edad es la de ahora; si no, la que se calculó al leer.
      const age = e.atMs !== null && now !== undefined ? Math.max(0, now - e.atMs) : (e.ageMs as number);
      if (age >= spanMs) continue;
      const i = width - 1 - Math.min(width - 1, Math.floor(age / bucket));
      cells[i].set(e.kind, (cells[i].get(e.kind) ?? 0) + 1);
    }
  } else {
    log.slice(-width).forEach((e, i, all) => cells[width - all.length + i].set(e.kind, 1));
  }
  const peak = Math.max(1, ...cells.map((c) => [...c.values()].reduce((a, b) => a + b, 0)));
  return {
    timed,
    cells: cells.map((c) => {
      const count = [...c.values()].reduce((a, b) => a + b, 0);
      if (count === 0) return { level: 0, kind: null, count: 0 };
      const kind = [...c.entries()].sort((a, b) => b[1] - a[1])[0][0];
      return { level: Math.min(LEVELS - 1, Math.max(1, Math.round((count / peak) * (LEVELS - 1)))), kind, count };
    }),
  };
}

export interface GanttRow {
  id: string;
  label: string;
  /** Posiciones 0..1 sobre el eje común. */
  start: number;
  end: number;
  running: boolean;
  status: string;
  durationMs: number;
}

/**
 * Posiciona los subagentes de una ronda sobre un eje común (`gantt_md` / `gantt_lines`).
 *
 * Si todos traen su edad de inicio, la barra empieza donde empezó el agente; si no, todas arrancan en cero y
 * el diagrama compara duraciones. Los que siguen trabajando crecen con `sinceReadMs`.
 *
 * @param agents subagentes de la ronda.
 * @param sinceReadMs milisegundos transcurridos desde la lectura del panel.
 * @returns filas, la duración total del eje y si las posiciones son reales.
 */
export function ganttRows(agents: readonly SwarmAgent[], sinceReadMs = 0): { rows: GanttRow[]; totalMs: number; placed: boolean } {
  const placed = agents.length > 0 && agents.every((a) => a.startedAgo !== null);
  const origin = placed ? Math.max(...agents.map((a) => a.startedAgo as number)) : 0;
  const spans = agents.map((a) => {
    const running = a.done === null;
    const duration = a.elapsedMs + (running ? sinceReadMs : 0);
    const start = placed ? origin - (a.startedAgo as number) : 0;
    return { a, running, start, end: start + Math.max(duration, 1) };
  });
  const totalMs = Math.max(1000, ...spans.map((s) => s.end));
  return {
    placed,
    totalMs,
    rows: spans.map(({ a, running, start, end }) => ({
      id: a.id, label: a.label, start: start / totalMs, end: end / totalMs, running, status: a.done ?? 'running', durationMs: end - start,
    })),
  };
}

/**
 * Duración de una fase del plan.
 *
 * @param p fase.
 * @param sinceReadMs milisegundos desde la lectura (solo cuenta si la fase sigue en curso).
 * @returns milisegundos, o `null` si no empezó.
 */
export function phaseMs(p: Phase, sinceReadMs = 0): number | null {
  if (p.startedAgo === null) return null;
  return Math.max(0, p.startedAgo - (p.endedAgo ?? -sinceReadMs));
}

/**
 * Recorta un texto a un número de filas estimadas (`fold_lines`).
 *
 * @param text texto con saltos de línea.
 * @param maxRows filas visibles.
 * @param width columnas estimadas por fila.
 * @returns líneas visibles y cuántas quedaron ocultas.
 */
export function foldLines(text: string, maxRows: number, width: number): { visible: string[]; hidden: number } {
  const lines = text.split('\n');
  const limit = Math.max(1, maxRows);
  const cols = Math.max(10, width);
  let rows = 0;
  for (let i = 0; i < lines.length; i++) {
    rows += Math.max(1, Math.ceil([...lines[i]].length / cols));
    if (rows > limit && i > 0) return { visible: lines.slice(0, i), hidden: lines.length - i };
  }
  return { visible: lines, hidden: 0 };
}

/**
 * Archivos más tocados, de más a menos.
 *
 * @param files archivo → veces.
 * @param take cuántos.
 */
export function topFiles(files: Record<string, number>, take: number): [string, number][] {
  return Object.entries(files).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, take);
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
