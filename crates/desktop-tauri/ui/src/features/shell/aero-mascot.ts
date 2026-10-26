/** Lógica de la mascota de la piel Frutiger Aero (la gota): cuándo anima y qué cara pone en cada estado. */
import type { MascotState } from './mascot.ts';

/** Sin interacción durante este tiempo la gota deja de animarse (igual que las burbujas de la piel). */
export const MASCOT_IDLE_MS = 10_000;

/**
 * Decide si la mascota se anima: solo con movimiento completo, con la ventana activa y con uso reciente.
 *
 * @param motion nivel de movimiento efectivo (`full`, `subtle` o `none`).
 * @param active ventana con foco y visible.
 * @param idleFor milisegundos sin interacción del usuario.
 */
export function mascotRuns(motion: string, active: boolean, idleFor: number): boolean {
  return motion === 'full' && active && idleFor < MASCOT_IDLE_MS;
}

/** Cara de cada estado: ojos y boca. */
export type Eyes = 'open' | 'up' | 'closed' | 'cross';
export type Mouth = 'smile' | 'flat' | 'frown' | 'open';

export const FACES: Readonly<Record<MascotState, { eyes: Eyes; mouth: Mouth }>> = {
  running: { eyes: 'up', mouth: 'flat' },
  waiting: { eyes: 'open', mouth: 'flat' },
  idle: { eyes: 'open', mouth: 'smile' },
  ok: { eyes: 'closed', mouth: 'open' },
  error: { eyes: 'cross', mouth: 'frown' },
  killed: { eyes: 'closed', mouth: 'flat' },
};
