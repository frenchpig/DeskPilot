import type { EffectContext } from '../../lib/theme/types.ts';
import { startChoreo } from './choreo.ts';

/** Cuadros largos (> LONG_FRAME_MS) dentro de WINDOW_MS que activan la bandera low-gpu. */
export const LONG_FRAME_MS = 50;
export const LONG_FRAME_LIMIT = 5;
export const LONG_FRAME_WINDOW_MS = 10_000;

export type LowGpuMode = 'on' | 'off' | 'auto';

/**
 * Modo de bajo consumo de GPU que pide la URL: `?lowgpu=1` lo fuerza, `?lowgpu=0` desactiva la
 * vigilancia automática (útil para medir y para pruebas deterministas); sin parámetro es automático.
 *
 * @param search cadena de consulta (`location.search`).
 * @returns `on`, `off` o `auto`.
 */
export function lowGpuMode(search: string): LowGpuMode {
  const value = new URLSearchParams(search).get('lowgpu');
  return value === '1' ? 'on' : value === '0' ? 'off' : 'auto';
}

/**
 * Decide si hay que degradar: demasiados cuadros largos recientes.
 *
 * @param stamps instantes (ms) en que se vio un cuadro largo.
 * @param now instante actual (ms).
 * @returns `true` si en la ventana reciente hay al menos `LONG_FRAME_LIMIT` cuadros largos.
 */
export function tooManyLongFrames(stamps: readonly number[], now: number): boolean {
  return stamps.filter((t) => now - t <= LONG_FRAME_WINDOW_MS).length >= LONG_FRAME_LIMIT;
}

/**
 * Ruido de 64 px sobre el degradado (da cuerpo al «vidrio» y evita bandas) y vigilancia de GPU.
 * El ruido es una capa fija sin pointer-events. Si la ventana acumula cuadros largos (Long Animation
 * Frames) o la URL pide `?lowgpu=1`, marca `data-low-gpu` en la raíz y el CSS apaga el desenfoque y el ruido.
 * Además arranca la coreografía (`choreo.ts`, anime.js bajo demanda) y monta el velo fijo que destella al pasar a error.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que quita las capas, la coreografía, el observador y la bandera que puso este efecto.
 */
export function mount(ctx: EffectContext): () => void {
  const noise = document.createElement('div');
  noise.className = 'fx-glass-noise';
  noise.setAttribute('aria-hidden', 'true');
  const veil = document.createElement('div');
  veil.className = 'fx-glass-veil';
  veil.setAttribute('aria-hidden', 'true');
  document.body.append(noise, veil);

  const choreo = typeof matchMedia === 'function' ? startChoreo(ctx, veil) : null;
  const unsubscribe = ctx.subscribe(() => choreo?.refresh());

  let ownFlag = false;
  const setLowGpu = (): void => {
    if (ctx.root.dataset.lowGpu === 'true') return;
    ctx.root.dataset.lowGpu = 'true';
    ownFlag = true;
  };

  const mode = lowGpuMode(location.search);
  let observer: PerformanceObserver | undefined;
  if (mode === 'on') {
    setLowGpu();
  } else if (mode === 'auto') {
    const stamps: number[] = [];
    try {
      observer = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (e.duration > LONG_FRAME_MS) stamps.push(performance.now());
        if (tooManyLongFrames(stamps, performance.now())) {
          setLowGpu();
          observer?.disconnect();
        }
        stamps.splice(0, Math.max(0, stamps.length - LONG_FRAME_LIMIT * 2));
      });
      observer.observe({ type: 'long-animation-frame', buffered: false });
    } catch {
      // Sin Long Animation Frames en este motor: el desenfoque se queda solo en los efímeros, que ya es barato.
    }
  }

  return () => {
    observer?.disconnect();
    unsubscribe();
    choreo?.stop();
    noise.remove();
    veil.remove();
    if (ownFlag) delete ctx.root.dataset.lowGpu;
  };
}
