import type { MascotSize } from './mascot.ts';

/** Alto de ventana (px) desde el que la mascota del pie del árbol se pinta en tamaño `md`. */
export const FOOT_MASCOT_MD_MIN_PX = 780;

/** Alto de ventana (px) desde el que la mascota del pie del árbol se pinta en `sm` (por debajo, en `xs`). */
export const FOOT_MASCOT_SM_MIN_PX = 640;

/**
 * Tamaño de la mascota del pie del árbol según el alto de la ventana: la lista de sesiones tiene prioridad sobre el adorno.
 *
 * @param viewportHeight alto interior de la ventana en píxeles.
 * @returns `md` con holgura, `sm` en alturas medias y `xs` en ventanas bajas (nunca desaparece).
 */
export function footMascotSize(viewportHeight: number): MascotSize {
  if (viewportHeight >= FOOT_MASCOT_MD_MIN_PX) return 'md';
  if (viewportHeight >= FOOT_MASCOT_SM_MIN_PX) return 'sm';
  return 'xs';
}
