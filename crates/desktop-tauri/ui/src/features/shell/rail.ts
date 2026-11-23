import type { ViewDef } from './registry.ts';

/** Vistas de configuración: van al pie del rail, junto a la paleta, y no compiten con las de trabajo. */
export const RAIL_FOOT_IDS: ReadonlySet<string> = new Set(['settings', 'appearance']);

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
