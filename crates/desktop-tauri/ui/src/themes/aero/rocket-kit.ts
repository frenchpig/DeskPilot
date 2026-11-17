/**
 * Piezas comunes del Ship it Aero (el diente de león de cristal): paleta, medidas del jardín, materiales brillantes al
 * estilo Vista y utilidades de interpolación compartidas por el jardín, las semillas y el aire.
 */
import type * as ThreeNs from 'three';

export type Three = typeof ThreeNs;
export type Own = <T extends { dispose(): void }>(o: T) => T;
export type Glossy = (color: number, opacity?: number, shininess?: number) => ThreeNs.MeshPhongMaterial;

export const WHITE = 0xffffff;
export const PEARL = 0xf2f9ff;
export const AQUA = 0x2cb0e6;
export const AQUA_LIGHT = 0x9fe6ff;
export const WATER = 0x3cc6f2;
export const GLASS = 0xd9f4ff;
export const CHROME = 0xa3b8c8;
export const LEAF = 0x5cc94a;
export const LEAF_DARK = 0x2f9a3a;
export const LIME = 0xa4e38a;
export const BLISS = 0x6fd04c;
export const AMBER = 0xf7b733;
export const KOI = 0xff7a2a;
export const SUN = 0xffd21f;
export const SUN_DEEP = 0xffa41b;
export const STORM = 0xaabdce;
export const LED_OFF = 0x9cc6dc;
export const RAINBOW = [0xff6b8a, 0xffb347, 0xffe866, 0x8be06a, 0x4fc3f0, 0x9d8cf5];

/** Cara superior de la plataforma de cristal (sobre el ancla del techo de la torre). */
export const DECK_Y = 0.1;
/** Radio de la plataforma redonda. */
export const PAD_R = 0.62;
/** Altura del agua del estanque en anillo. */
export const POND_Y = 0.083;
/** Radio medio del estanque en anillo (por donde nadan los koi). */
export const POND_R = PAD_R * 0.86;
/** Pie del tallo: cima de la colina «Bliss» del centro. */
export const STEM_BASE_Y = DECK_Y + 0.075;
/** Tramos del tallo y largo de cada uno. */
export const STEM_SEGMENTS = 4;
export const STEM_SEG_LEN = 0.3;
/** Radio del vilano completo (centro de la cabezuela a la punta de los paraguas). */
export const PUFF_R = 0.38;
/** Torre del aerogenerador: base sobre la cubierta, altura del mástil y radio de las palas. */
export const TURBINE_AT = { x: -0.5, z: -0.36 } as const;
export const TURBINE_H = 1.95;
export const TURBINE_R = 0.34;
/** Altura de la campana de pétalos de cristal cerrada. */
export const BUD_H = 2.02;
/** Giro de la escena para mirar a cámara como las pantallas de las torres Aero. */
export const FACING = 0.5;
/** Escala del conjunto en el Mundo (las medidas de arriba son de diseño). */
export const SCALE = 1.2;
/** Altura que libra todo el conjunto sobre el ancla (marca «?»), ya escalada. */
export const CLEARANCE = (DECK_Y + TURBINE_H + TURBINE_R + 0.15) * SCALE;

/**
 * Generador pseudoaleatorio con semilla: el jardín y las semillas varían entre sí pero se repiten en cada lanzamiento.
 *
 * @param seed semilla inicial.
 * @returns función que devuelve valores en [0, 1).
 */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** @returns `u` acotado a [0, 1]. */
function clamp01(u: number): number {
  return u < 0 ? 0 : u > 1 ? 1 : u;
}

/** @returns curva suave de 0 a 1 entre `a` y `b`. */
export function smooth(a: number, b: number, x: number): number {
  const u = clamp01((x - a) / (b - a));
  return u * u * (3 - 2 * u);
}

/** @returns interpolación lineal de `a` a `b` con `u` acotado. */
export function mix(a: number, b: number, u: number): number {
  return a + (b - a) * clamp01(u);
}

/**
 * Acerca `value` a `target` a velocidad constante, sin pasarse.
 *
 * @param value valor actual.
 * @param target objetivo.
 * @param step avance máximo en este paso (velocidad × dt; `Infinity` salta al objetivo).
 * @returns valor nuevo.
 */
export function approach(value: number, target: number, step: number): number {
  if (value < target) return Math.min(target, value + step);
  return Math.max(target, value - step);
}

/** @returns `true` si el sistema pide movimiento reducido (sin `window`, como en las pruebas, `false`). */
export function prefersCalm(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Fábrica de materiales brillantes al estilo Vista: Phong con especular blanco y, si se pide, cristal traslúcido.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns función `(color, opacity?, shininess?)` que crea el material.
 */
export function glossy(THREE: Three, own: Own): Glossy {
  return (color, opacity = 1, shininess = 140) =>
    own(new THREE.MeshPhongMaterial({
      color,
      specular: WHITE,
      shininess,
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity >= 1,
      side: opacity < 1 ? THREE.DoubleSide : THREE.FrontSide,
    }));
}

/**
 * Coloca `o` en `(x, y, z)` y lo cuelga de `group`.
 *
 * @returns el mismo objeto, para encadenar ajustes.
 */
export function put<T extends ThreeNs.Object3D>(group: ThreeNs.Object3D, o: T, x: number, y: number, z: number): T {
  o.position.set(x, y, z);
  group.add(o);
  return o;
}

/**
 * Estrella de cuatro puntas (destello de lente de 2007) con núcleo redondo.
 *
 * @param THREE módulo three.
 * @param ray geometría de un rayo (caja alargada en x).
 * @param core geometría del núcleo.
 * @param mat material compartido.
 * @returns grupo de la estrella, oculto.
 */
export function flareStar(THREE: Three, ray: ThreeNs.BufferGeometry, core: ThreeNs.BufferGeometry, mat: ThreeNs.Material): ThreeNs.Group {
  const star = new THREE.Group();
  const v = new THREE.Mesh(ray, mat);
  v.rotation.z = Math.PI / 2;
  star.add(new THREE.Mesh(ray, mat), v, new THREE.Mesh(core, mat));
  star.visible = false;
  return star;
}
