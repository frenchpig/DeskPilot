/**
 * Duración de las herramientas observadas en vivo. El servicio no manda marcas de tiempo por herramienta, así que se
 * mide desde que la interfaz la ve «en curso» hasta que la ve terminar; las que llegan ya terminadas (historial) no
 * tienen duración y no se inventa ninguna.
 */

interface Timing { start: number; end: number | null }

const timings = new Map<string, Timing>();
const MAX_TRACKED = 500;

/**
 * Anota el estado visto de una herramienta.
 *
 * @param id identificador de la herramienta.
 * @param running si está en curso.
 * @param now instante (ms).
 * @returns su tiempo medido, o `null` si no se vio en curso.
 */
export function observeTool(id: string, running: boolean, now = Date.now()): Timing | null {
  const known = timings.get(id);
  if (running) {
    if (!known) {
      if (timings.size >= MAX_TRACKED) timings.delete(timings.keys().next().value as string);
      timings.set(id, { start: now, end: null });
    }
  } else if (known && known.end === null) {
    known.end = now;
  }
  const t = timings.get(id);
  return t ? { ...t } : null;
}

/** Olvida todo lo medido (pruebas). */
export function resetTimings(): void {
  timings.clear();
}

/**
 * Duración legible de una herramienta medida.
 *
 * @param t tiempo medido.
 * @param now instante actual (ms) si sigue en curso.
 * @returns «1,4 s», «12 s», «1 min 05 s» o `null` si no hay medición.
 */
export function durationText(t: Timing | null, now: number): string | null {
  if (!t) return null;
  const ms = Math.max(0, (t.end ?? now) - t.start);
  if (ms < 10_000) return `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
  const s = Math.floor(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}
