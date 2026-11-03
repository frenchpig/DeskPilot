import type { MascotSize } from './mascot.ts';

/** Alto de ventana (px) desde el que la mascota del pie del árbol conserva su tamaño completo. */
export const MASCOT_FULL_MIN_PX = 900;

/** Alto de ventana (px) desde el que la mascota del pie del árbol sigue visible, aunque más pequeña. */
export const MASCOT_SMALL_MIN_PX = 720;

/** Tamaño de la mascota del pie del árbol: `none` la oculta para dejar la altura a la lista de sesiones. */
export type FootMascot = MascotSize | 'none';

/**
 * Decide cuánta altura cede la mascota del pie del árbol según el alto de la ventana: la lista de sesiones
 * tiene prioridad sobre el adorno.
 *
 * @param viewportHeight alto interior de la ventana en píxeles.
 * @returns `md` con holgura, `sm` en alturas medias y `none` en ventanas bajas.
 */
export function footMascotSize(viewportHeight: number): FootMascot {
  if (viewportHeight >= MASCOT_FULL_MIN_PX) return 'md';
  if (viewportHeight >= MASCOT_SMALL_MIN_PX) return 'sm';
  return 'none';
}
