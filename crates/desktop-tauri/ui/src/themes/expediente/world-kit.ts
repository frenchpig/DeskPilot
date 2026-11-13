/**
 * Tipos y utilidades comunes de los módulos del Mundo Expediente: la noche de Martinaise vista desde la mesa del
 * detective. Sin dependencias de escena; todo lo que hay aquí es puro o de un solo uso.
 */
import type * as ThreeNs from 'three';
import type { WorldPalette } from '../unix/world-palette.ts';

export type Three = typeof ThreeNs;
export type Own = <T extends { dispose(): void }>(o: T) => T;

/** Entradas mínimas que necesita cualquier capa del mundo. */
export interface Kit {
  THREE: Three;
  own: Own;
  pal: WorldPalette;
  /** Grupo al que la capa añade su decorado. */
  root: ThreeNs.Object3D;
}

/** Estado del mundo que modula el movimiento (igual que `WorldFxCtx`). */
export interface Mood {
  busy: number;
  error: boolean;
  calm: boolean;
}

/**
 * Pseudoaleatorio determinista en [0, 1).
 *
 * @param i semilla numérica.
 * @returns valor estable para la misma semilla.
 */
export function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Convierte un color hexadecimal numérico en `#rrggbb`. */
export function css(c: number): string {
  return `#${c.toString(16).padStart(6, '0')}`;
}

/** Limita `v` al intervalo [0, 1]. */
export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** ¿El usuario pidió reducir el movimiento? Se lee una vez al crear la piel. */
export function prefersCalm(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const memo = new Map<string, { dispose(): void }>();

/**
 * Recurso compartido entre torres, cubiertas y atmósfera: se crea una vez y se registra en cada árbol o escena que lo
 * usa (liberar un recurso de three es idempotente y se vuelve a subir a la GPU si se reutiliza).
 *
 * @param key nombre estable del recurso.
 * @param make fábrica, solo se llama la primera vez.
 * @param own registro de recursos del árbol o de la escena.
 * @returns el recurso compartido.
 */
export function shared<T extends { dispose(): void }>(key: string, make: () => T, own: Own): T {
  let hit = memo.get(key) as T | undefined;
  if (!hit) {
    hit = make();
    memo.set(key, hit);
  }
  return own(hit);
}

/**
 * Semilla estable para decorar un lugar del mundo a partir de su posición.
 *
 * @param x coordenada x del lugar.
 * @param z coordenada z del lugar.
 * @returns semilla numérica.
 */
export function placeSeed(x: number, z: number): number {
  return Math.round(x * 10) * 7.31 + Math.round(z * 10) * 3.17 + 11;
}
