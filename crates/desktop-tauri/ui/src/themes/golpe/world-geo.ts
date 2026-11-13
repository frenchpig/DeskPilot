/**
 * Geometrías procedurales del Mundo Golpe: prismas y planos con el borde superior cortado en diagonal (paneles
 * recortados), la máscara (casco elipsoidal con barbilla y nariz) y el telón con pliegues animables. Sin assets y sin
 * asignaciones por fotograma salvo en la construcción.
 */
import type * as ThreeNs from 'three';
import { curtainFold } from './world-logic.ts';

type Three = typeof ThreeNs;

/** Parte de una geometría fusionada con su color de vértice. */
export interface ColoredPart {
  geo: ThreeNs.BufferGeometry;
  color: number;
}

/**
 * Fusiona geometrías en una sin índice con color de vértice (posición, normal, uv y color).
 *
 * @param parts geometrías con su color; se liberan tras la fusión.
 * @returns geometría fusionada.
 */
export function mergeColored(THREE: Three, parts: readonly ColoredPart[]): ThreeNs.BufferGeometry {
  const flat = parts.map((p) => (p.geo.index ? p.geo.toNonIndexed() : p.geo));
  const count = flat.reduce((n, g) => n + g.getAttribute('position').count, 0);
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const col = new Float32Array(count * 3);
  const c = new THREE.Color();
  let at = 0;
  flat.forEach((g, k) => {
    const n = g.getAttribute('position').count;
    pos.set(g.getAttribute('position').array, at * 3);
    nor.set(g.getAttribute('normal').array, at * 3);
    const u = g.getAttribute('uv');
    if (u) uv.set(u.array, at * 2);
    c.setHex(parts[k].color);
    for (let i = 0; i < n; i += 1) col.set([c.r, c.g, c.b], (at + i) * 3);
    at += n;
  });
  for (const p of parts) p.geo.dispose();
  for (const g of flat) g.dispose();
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

/** Caja de `w×h×d` centrada en (x, y, z). */
export function boxAt(THREE: Three, w: number, h: number, d: number, x: number, y: number, z: number): ThreeNs.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

/**
 * Prisma de ancho, alto y fondo unidad con la base en y = 0 y el borde superior cortado en diagonal.
 *
 * @param slant inclinación del corte: la cara superior sube `slant` a lo ancho (positivo = derecha más alta).
 * @returns geometría lista para escalar a (ancho, alto, fondo).
 */
export function slantPrism(THREE: Three, slant: number): ThreeNs.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, 0.5, 0);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i += 1) {
    if (pos.getY(i) > 0.9) pos.setY(i, 1 + slant * pos.getX(i));
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Plano de ancho y alto unidad con la base en y = 0 y el borde superior cortado en diagonal (mismo corte que `slantPrism`).
 *
 * @param slant inclinación del corte.
 */
export function slantPlane(THREE: Three, slant: number): ThreeNs.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1);
  g.translate(0, 0.5, 0);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i += 1) {
    if (pos.getY(i) > 0.9) pos.setY(i, 1 + slant * pos.getX(i));
  }
  return g;
}

/**
 * Haz de foco: cono abierto con el vértice en el origen.
 *
 * @param length largo del haz.
 * @param radius radio de la base.
 * @param alongZ si es `true` el eje apunta a +Z (para `lookAt`); si no, hacia -Y.
 */
export function beamGeometry(THREE: Three, length: number, radius: number, alongZ: boolean): ThreeNs.BufferGeometry {
  const g = new THREE.CylinderGeometry(0, radius, length, 20, 1, true);
  g.translate(0, -length / 2, 0);
  if (alongZ) g.rotateX(-Math.PI / 2);
  return g;
}

/** Medidas de la máscara en unidades de modelo. */
export const MASK = { rx: 0.3, ry: 0.38, depth: 0.17 } as const;

/**
 * Máscara: media esfera ahusada hacia la barbilla, con puente de nariz, y UV por proyección frontal.
 *
 * @returns geometría abierta por detrás, con el rostro hacia +Z, centrada en el origen.
 */
export function maskGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 30, 24, 0, Math.PI, 0, Math.PI);
  const pos = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < pos.count; i += 1) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);
    const taper = uy < 0.2 ? 1 - 0.42 * ((0.2 - uy) / 1.2) ** 1.4 : 1;
    const x = ux * MASK.rx * taper;
    const y = uy * MASK.ry;
    const ridge = 0.05 * Math.exp(-(x * x) / (2 * 0.035 * 0.035)) * Math.exp(-((y + 0.02) ** 2) / (2 * 0.13 * 0.13));
    pos.setXYZ(i, x, y, uz * MASK.depth + (uz > 0 ? ridge : 0));
    uv.setXY(i, x / (2 * MASK.rx) + 0.5, y / (2 * MASK.ry) + 0.5);
  }
  g.computeVertexNormals();
  return g;
}

/** Telón con pliegues: geometría y actualización por fotograma de su relieve y sombreado. */
export interface Curtain {
  geo: ThreeNs.BufferGeometry;
  /**
   * Recalcula pliegues y sombreado.
   * @param sway fase del vaivén (radianes).
   * @param amp amplitud del vaivén en unidades de mundo.
   */
  update(sway: number, amp: number): void;
}

/**
 * Telón colgante con color de vértice (terciopelo rojo, más oscuro arriba).
 *
 * @param w ancho.
 * @param h alto (cuelga desde y = h hasta y = 0).
 * @param folds número de pliegues a lo ancho.
 * @param depth profundidad de los pliegues.
 */
export function curtainGeometry(THREE: Three, w: number, h: number, folds: number, depth: number): Curtain {
  const cols = Math.max(8, Math.round(w * 9));
  const rows = 4;
  const geo = new THREE.PlaneGeometry(w, h, cols, rows);
  geo.translate(0, h / 2, 0);
  const pos = geo.getAttribute('position');
  const col = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  geo.setAttribute('color', col);
  const dark = new THREE.Color(0x2a0207);
  const lit = new THREE.Color(0xc40016);
  const tmp = new THREE.Color();
  const update = (sway: number, amp: number): void => {
    for (let iy = 0; iy <= rows; iy += 1) {
      const low = iy / rows;
      for (let ix = 0; ix <= cols; ix += 1) {
        const i = iy * (cols + 1) + ix;
        const f = curtainFold(ix / cols, folds, sway * (0.4 + 0.6 * low));
        pos.setZ(i, f.z * (depth + amp * low));
        tmp.copy(dark).lerp(lit, f.shade * f.shade * (0.45 + 0.55 * low));
        col.setXYZ(i, tmp.r, tmp.g, tmp.b);
      }
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
  };
  update(0, 0);
  return { geo, update };
}
