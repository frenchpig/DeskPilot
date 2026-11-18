import type { MascotSize } from './mascot.ts';
import type { ViewDef } from './registry.ts';

/** Vistas de configuración: van al pie del rail, junto a la paleta, y no compiten con las de trabajo. */
export const RAIL_FOOT_IDS: ReadonlySet<string> = new Set(['settings', 'appearance']);

/** Alto de ventana (px) desde el que la mascota del rail se pinta en tamaño `sm`. */
export const RAIL_MASCOT_SM_MIN_PX = 860;

/** Alto de ventana (px) desde el que la mascota del rail sigue visible (en `xs`). */
export const RAIL_MASCOT_XS_MIN_PX = 640;

/**
 * Reparte las vistas navegables entre el cuerpo y el pie del rail conservando su orden.
 *
 * @param views vistas ya filtradas por `nav !== false` y ordenadas.
 * @returns `main` (trabajo) y `foot` (configuración).
 */
export function splitRailViews(views: readonly ViewDef[]): { main: ViewDef[]; foot: ViewDef[] } {
  const main: ViewDef[] = [];
  const foot: ViewDef[] = [];
  for (const v of views) (RAIL_FOOT_IDS.has(v.id) ? foot : main).push(v);
  return { main, foot };
}

/**
 * Tamaño de la mascota del rail según el alto de la ventana: los botones de vista tienen prioridad sobre el adorno.
 *
 * @param viewportHeight alto interior de la ventana en píxeles.
 * @returns `sm` con holgura, `xs` en alturas medias y `none` en ventanas bajas.
 */
export function railMascotSize(viewportHeight: number): MascotSize | 'none' {
  if (viewportHeight >= RAIL_MASCOT_SM_MIN_PX) return 'sm';
  if (viewportHeight >= RAIL_MASCOT_XS_MIN_PX) return 'xs';
  return 'none';
}
