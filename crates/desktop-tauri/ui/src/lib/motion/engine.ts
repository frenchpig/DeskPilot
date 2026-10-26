/** Niveles de movimiento que el usuario puede elegir. */
export type MotionLevel = 'full' | 'subtle' | 'none';

export const MOTION_LEVELS: readonly MotionLevel[] = ['full', 'subtle', 'none'];

const RANK: Record<MotionLevel, number> = { none: 0, subtle: 1, full: 2 };

/**
 * Nivel efectivo: el más restrictivo entre el ajuste propio y `prefers-reduced-motion`.
 *
 * @param user ajuste elegido por el usuario.
 * @param reducedMotion si el sistema pide reducir el movimiento.
 * @returns `none` cuando el sistema pide reducir; si no, el ajuste del usuario.
 */
export function effectiveMotion(user: MotionLevel, reducedMotion: boolean): MotionLevel {
  const system: MotionLevel = reducedMotion ? 'none' : 'full';
  return RANK[user] <= RANK[system] ? user : system;
}

/**
 * Normaliza un valor desconocido (p. ej. leído de `localStorage`) a un nivel válido.
 *
 * @param value cualquier valor.
 * @param fallback nivel si no es válido.
 * @returns un nivel de movimiento.
 */
export function parseMotion(value: unknown, fallback: MotionLevel = 'full'): MotionLevel {
  return MOTION_LEVELS.includes(value as MotionLevel) ? (value as MotionLevel) : fallback;
}

/**
 * Ejecuta un cambio de vista con View Transitions si el nivel lo permite.
 *
 * @param level nivel de movimiento efectivo.
 * @param update función que aplica el cambio de DOM (síncrona al terminar).
 * @returns promesa que se resuelve cuando el DOM ya cambió.
 */
export async function transitionView(level: MotionLevel, update: () => void | Promise<void>): Promise<void> {
  const doc = document as Document & { startViewTransition?: (cb: () => void | Promise<void>) => { updateCallbackDone: Promise<void> } };
  if (level === 'none' || typeof doc.startViewTransition !== 'function') {
    await update();
    return;
  }
  await doc.startViewTransition(update).updateCallbackDone;
}
