import type { EffectContext } from '../../lib/theme/types.ts';
import { startChoreo } from './choreo.ts';

/** Máximo de burbujas simultáneas (presupuesto de la piel). */
export const MAX_BUBBLES = 24;
/** Sin interacción durante este tiempo, las burbujas se detienen. */
export const IDLE_MS = 10_000;
/** Cuadros por segundo de las burbujas. */
export const BUBBLE_FPS = 30;
const SEED = 0x5eed;

/**
 * Burbuja descrita solo con datos: el CSS la mueve con `transform`/`opacity` en la capa compuesta,
 * así que no hay `requestAnimationFrame`, ni pintado por cuadro, ni hilo principal implicado.
 */
export interface BubbleSpec {
  /** Posición horizontal en % del ancho. */
  x: number;
  /** Diámetro en px. */
  size: number;
  /** Duración de una subida completa, en segundos. */
  duration: number;
  /** Fase 0..1: dónde está en su subida (el retardo negativo la reparte por la pantalla). */
  phase: number;
  /** Balanceo horizontal en px. */
  sway: number;
  /** Opacidad máxima. */
  alpha: number;
}

/**
 * PRNG determinista (mulberry32) para que la disposición sea igual en cada carga.
 *
 * @param seed semilla de 32 bits.
 * @returns generador de números en [0, 1).
 */
export function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Genera la disposición inicial de las burbujas.
 *
 * @param count número de burbujas (se recorta a `MAX_BUBBLES`; negativos cuentan como 0).
 * @returns burbujas deterministas, las grandes más lentas (paralaje).
 */
export function makeBubbles(count: number): BubbleSpec[] {
  const rand = rng(SEED);
  const total = Math.max(0, Math.min(Math.floor(count), MAX_BUBBLES));
  return Array.from({ length: total }, (_, i) => {
    const size = 14 + rand() * 76;
    return {
      x: ((i + rand() * 0.8) / total) * 100,
      size: Math.round(size),
      duration: Math.round(34 + size * 0.55 + rand() * 14),
      phase: rand(),
      sway: Math.round(10 + rand() * 26),
      alpha: Math.round((0.5 + rand() * 0.4) * 100) / 100,
    };
  });
}

/**
 * Decide si las burbujas deben moverse.
 *
 * @param motion nivel de movimiento efectivo.
 * @param active la ventana tiene foco y es visible.
 * @param idleFor milisegundos sin interacción del usuario.
 * @returns `true` solo con movimiento completo, foco y actividad reciente.
 */
export function shouldRun(motion: string, active: boolean, idleFor: number): boolean {
  return motion === 'full' && active && idleFor < IDLE_MS;
}

/**
 * Pasos de un tramo de la subida para limitar el movimiento a `BUBBLE_FPS` (el compositor no produce cuadros de más).
 *
 * @param duration duración de la subida completa en segundos (cuatro tramos).
 * @returns número de pasos por tramo, al menos 1.
 */
export function stepsPerLeg(duration: number): number {
  return Math.max(1, Math.round((duration / 4) * BUBBLE_FPS));
}

/** Crea el elemento de una burbuja con sus variables CSS (CSSOM, compatible con la CSP). */
function createBubble(spec: BubbleSpec): HTMLElement {
  const el = document.createElement('i');
  el.style.setProperty('--x', `${spec.x.toFixed(2)}%`);
  el.style.setProperty('--size', `${spec.size}px`);
  el.style.setProperty('--dur', `${spec.duration}s`);
  el.style.setProperty('--steps', String(stepsPerLeg(spec.duration)));
  el.style.setProperty('--p', String(Math.round(spec.phase * 1000) / 1000));
  el.style.setProperty('--sway', `${spec.sway}px`);
  el.style.setProperty('--a', String(spec.alpha));
  return el;
}

/**
 * Burbujas de Frutiger Aero: ≤24 elementos animados por el compositor. Corren solo con movimiento
 * completo, ventana con foco y actividad reciente; en cualquier otro caso quedan quietas.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que detiene el temporizador de inactividad y quita las burbujas.
 */
export function mount(ctx: EffectContext): () => void {
  const host = document.createElement('div');
  host.className = 'fx-aero-bubbles';
  host.setAttribute('aria-hidden', 'true');
  host.append(...makeBubbles(MAX_BUBBLES).map(createBubble));
  document.body.prepend(host);

  let lastActivity = performance.now();
  let timer = 0;

  const apply = (): void => {
    host.dataset.run = String(shouldRun(ctx.motion(), ctx.active(), performance.now() - lastActivity));
  };

  /** Un único temporizador de baja frecuencia: se reprograma por lo que falta, nunca por evento. */
  const watchIdle = (): void => {
    const left = IDLE_MS - (performance.now() - lastActivity);
    if (left > 0) {
      timer = window.setTimeout(watchIdle, left + 20);
      return;
    }
    timer = 0;
    apply();
  };

  /** Recalcula el estado y arma el vigilante de inactividad si las burbujas pasan a moverse. */
  const refresh = (): void => {
    apply();
    if (!timer && host.dataset.run === 'true') timer = window.setTimeout(watchIdle, IDLE_MS + 20);
  };

  const wake = (): void => {
    lastActivity = performance.now();
    if (host.dataset.run !== 'true') refresh();
  };

  const choreo = typeof matchMedia === 'function' ? startChoreo(ctx) : null;
  refresh();
  const unsubscribe = ctx.subscribe(() => {
    if (ctx.active() && ctx.motion() === 'full') lastActivity = performance.now();
    refresh();
    choreo?.refresh();
  });
  window.addEventListener('pointermove', wake, { passive: true });
  window.addEventListener('pointerdown', wake, { passive: true });
  window.addEventListener('keydown', wake, { passive: true });

  return () => {
    window.clearTimeout(timer);
    unsubscribe();
    choreo?.stop();
    window.removeEventListener('pointermove', wake);
    window.removeEventListener('pointerdown', wake);
    window.removeEventListener('keydown', wake);
    host.remove();
  };
}
