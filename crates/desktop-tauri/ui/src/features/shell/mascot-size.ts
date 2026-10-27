import type { MascotSize } from './mascot.ts';

/** Ancho y alto en píxeles de las mascotas de SVG (la caja del dibujo es 72x84). */
export const SVG_SIZE: Readonly<Record<MascotSize, readonly [number, number]>> = { md: [72, 84], sm: [44, 52], xs: [30, 35] };

/** Ancho y alto del monitor CRT de Aero (la caja del dibujo es 84x80). */
export const MONITOR_SIZE: Readonly<Record<MascotSize, readonly [number, number]>> = { md: [84, 80], sm: [52, 50], xs: [36, 34] };
