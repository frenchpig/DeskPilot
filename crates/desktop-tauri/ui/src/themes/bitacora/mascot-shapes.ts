/** Geometría de las mascotas de la bitácora (sin dependencias de Svelte): tamaños, anclas del anillo y chispas. */
import type { MascotSize } from '../../features/shell/mascot.ts';

/** Figuras del catálogo, derivadas del `kind` del manifiesto. */
export type Variant = 'malvavisco' | 'sonda' | 'fogata';

/** Lado en píxeles de la figura por hueco (pie del árbol, cabecera del panel, chat). */
export const SIZE: Readonly<Record<MascotSize, number>> = { md: 116, sm: 46, xs: 24 };

/** Centro y radio del anillo del bucle y de la supernova, en la caja 100x100 de cada figura. */
export const ANCHOR: Readonly<Record<Variant, { x: number; y: number; r: number }>> = {
  malvavisco: { x: 60, y: 34, r: 30 },
  sonda: { x: 50, y: 54, r: 42 },
  fogata: { x: 50, y: 56, r: 40 },
};

/** Esquina donde la figura sostiene el utensilio de la pose (caja de 20x20). */
export const GLYPH_AT: Readonly<Record<Variant, readonly [number, number]>> = {
  malvavisco: [70, 58],
  sonda: [72, 2],
  fogata: [70, 6],
};

/** Chispas por figura: posición (x, y) y radio. */
export const SPARKS: Readonly<Record<Variant, readonly (readonly [number, number, number])[]>> = {
  malvavisco: [[82, 24, 4], [86, 44, 3], [38, 14, 3.4], [74, 8, 3], [50, 60, 3], [92, 32, 2.6]],
  sonda: [[14, 32, 3.4], [88, 34, 3.4], [22, 78, 3], [80, 80, 3]],
  fogata: [[34, 40, 3], [66, 30, 3.4], [56, 12, 3], [42, 22, 2.6], [72, 48, 2.6]],
};

/** Ángulo (en radianes, ejes de pantalla) del marcador del bucle: el extremo del arco de progreso. */
const DOT_ANGLE = (169.1 * Math.PI) / 180;

const num = (n: number): string => String(Math.round(n * 100) / 100);

/**
 * Elige la figura de un `kind` del manifiesto.
 *
 * @param kind identificador de la mascota (`bitacora-malvavisco`, `bitacora-sonda`, `bitacora-fogata`).
 * @returns la figura; cualquier otro valor cae en el malvavisco.
 */
export function variantOf(kind: string): Variant {
  if (kind.endsWith('sonda')) return 'sonda';
  if (kind.endsWith('fogata')) return 'fogata';
  return 'malvavisco';
}

/**
 * Posición del marcador sobre el anillo del bucle.
 *
 * @param a ancla del anillo.
 * @returns coordenadas del punto en la caja 100x100.
 */
export function dotAt(a: { x: number; y: number; r: number }): { x: number; y: number } {
  return { x: a.x + a.r * Math.cos(DOT_ANGLE), y: a.y + a.r * Math.sin(DOT_ANGLE) };
}

/**
 * Trazo de los ocho rayos de la supernova, de dentro hacia fuera del anillo.
 *
 * @param a ancla del anillo.
 * @returns datos de un `path` (`M…L…` por rayo).
 */
export function raysPath(a: { x: number; y: number; r: number }): string {
  const parts: string[] = [];
  for (let k = 0; k < 8; k++) {
    const t = (k * Math.PI) / 4;
    const [c, s] = [Math.cos(t), Math.sin(t)];
    parts.push(`M${num(a.x + (a.r - 1) * c)} ${num(a.y + (a.r - 1) * s)}L${num(a.x + (a.r + 8) * c)} ${num(a.y + (a.r + 8) * s)}`);
  }
  return parts.join('');
}

/**
 * Rombo de una chispa centrado en el origen.
 *
 * @param s semialtura del rombo.
 * @returns datos de un `path` cerrado.
 */
export function sparkPath(s: number): string {
  const w = num(s * 0.4);
  return `M0 ${num(-s)}L${w} 0 0 ${num(s)}-${w} 0Z`;
}
