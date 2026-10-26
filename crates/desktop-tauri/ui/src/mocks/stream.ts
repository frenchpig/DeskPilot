/** Cadencia máxima de entrega de deltas, igual que el tope de 20 Hz del núcleo. */
export const STREAM_HZ = 20;

export interface StreamOptions {
  /** Texto completo que se emite. */
  script: string;
  /** Caracteres por entrega. */
  charsPerTick?: number;
  /** Recibe el texto acumulado. */
  onDelta(text: string): void;
  /** Se llama al terminar. */
  onDone(text: string): void;
}

/**
 * Streaming simulado: emite el guion en trozos a `STREAM_HZ`, como el delta del servicio.
 *
 * @param opts configuración del flujo.
 * @returns función que lo cancela.
 */
export function startStream(opts: StreamOptions): () => void {
  const step = opts.charsPerTick ?? 14;
  let at = 0;
  const timer = setInterval(() => {
    at = Math.min(opts.script.length, at + step);
    if (at >= opts.script.length) {
      clearInterval(timer);
      opts.onDone(opts.script);
      return;
    }
    opts.onDelta(opts.script.slice(0, at));
  }, 1000 / STREAM_HZ);
  return () => clearInterval(timer);
}
