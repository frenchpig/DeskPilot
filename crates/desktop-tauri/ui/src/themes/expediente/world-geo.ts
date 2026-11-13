/**
 * Geometrías procedurales del Mundo Expediente: piezas fusionadas con color por vértice (mesa, lámpara, máquina de
 * escribir), el dado redondeado con las seis caras mapeadas a un atlas, el sombrero y los hilos. Todo se construye una
 * vez; sin assets ni asignaciones por fotograma.
 */
import type * as ThreeNs from 'three';
import type { Three } from './world-kit.ts';

/** Pieza coloreada para fusionar en una sola geometría. */
export interface Part {
  geo: ThreeNs.BufferGeometry;
  color: number;
}

/**
 * Fusiona piezas (posición, normal, uv y color) en una geometría sin índice.
 *
 * @param THREE módulo three.
 * @param parts geometrías con su color; se liberan tras la fusión.
 * @returns geometría fusionada con atributo `color`.
 */
export function mergeParts(THREE: Three, parts: readonly Part[]): ThreeNs.BufferGeometry {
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

/** Caja de `w×h×d` centrada en (x, y, z), con giro `ry` opcional sobre Y. */
export function boxAt(THREE: Three, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): ThreeNs.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

/** Cilindro vertical (o cono truncado) con base en `y`, centrado en (x, z). */
export function cylAt(THREE: Three, rTop: number, rBottom: number, h: number, x: number, y: number, z: number, seg = 14): ThreeNs.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBottom, h, seg);
  g.translate(x, y + h / 2, z);
  return g;
}

/** Cilindro horizontal con el eje a lo largo de X, centrado en (x, y, z). */
export function barX(THREE: Three, r: number, len: number, x: number, y: number, z: number, seg = 10): ThreeNs.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.rotateZ(Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

/** Multiplica las coordenadas uv (repite la textura sin clonarla). */
export function scaleUv(geo: ThreeNs.BufferGeometry, su: number, sv: number): ThreeNs.BufferGeometry {
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  uv.needsUpdate = true;
  return geo;
}

/** Caras del dado en el orden de `BoxGeometry` (+x, -x, +y, -y, +z, -z): valor impreso en cada una. */
export const DIE_FACES = [3, 4, 1, 6, 2, 5] as const;
const DIE_SEGMENTS = 4;

/**
 * Dado de lado 1 con aristas redondeadas y uv remapeadas al atlas 3×2 de `dieAtlas`.
 *
 * @param THREE módulo three.
 * @param radius radio del redondeo respecto al lado (0 a 0,25).
 * @returns geometría con normales suaves en las aristas.
 */
export function dieGeometry(THREE: Three, radius = 0.13): ThreeNs.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1, DIE_SEGMENTS, DIE_SEGMENTS, DIE_SEGMENTS);
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  const perFace = (DIE_SEGMENTS + 1) * (DIE_SEGMENTS + 1);
  const lim = 0.5 - radius;
  const v = new THREE.Vector3();
  const inner = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 1) {
    v.fromBufferAttribute(pos, i);
    inner.set(Math.max(-lim, Math.min(lim, v.x)), Math.max(-lim, Math.min(lim, v.y)), Math.max(-lim, Math.min(lim, v.z)));
    v.sub(inner).normalize();
    nor.setXYZ(i, v.x, v.y, v.z);
    pos.setXYZ(i, inner.x + v.x * radius, inner.y + v.y * radius, inner.z + v.z * radius);
    const face = Math.floor(i / perFace);
    const col = face % 3;
    const row = Math.floor(face / 3);
    uv.setXY(i, (col + 0.06 + uv.getX(i) * 0.88) / 3, (row + 0.06 + uv.getY(i) * 0.88) / 2);
  }
  return g;
}

/** Perfil (radio, altura) de un sombrero de fieltro: copa con hendidura, cinta y ala ladeada. */
const HAT_PROFILE: readonly [number, number][] = [
  [0, 0], [0.2, 0], [0.34, 0.012], [0.38, 0.03], [0.22, 0.045], [0.2, 0.05], [0.2, 0.13], [0.185, 0.165], [0.14, 0.17], [0.06, 0.158], [0, 0.15],
];

/**
 * Sombrero de detective (fedora) de revolución, con la base en y = 0.
 *
 * @param THREE módulo three.
 * @param scale factor de tamaño.
 * @returns geometría de revolución.
 */
export function hatGeometry(THREE: Three, scale: number): ThreeNs.BufferGeometry {
  const pts = HAT_PROFILE.map(([r, y]) => new THREE.Vector2(r * scale, y * scale));
  return new THREE.LatheGeometry(pts, 20);
}

/**
 * Hilo tensado entre dos puntos con una ligera comba hacia abajo.
 *
 * @param THREE módulo three.
 * @param a extremo de origen.
 * @param b extremo de destino.
 * @param sag descenso del punto medio.
 * @param radius grosor del hilo.
 * @returns tubo delgado.
 */
export function threadBetween(THREE: Three, a: ThreeNs.Vector3, b: ThreeNs.Vector3, sag: number, radius: number): ThreeNs.BufferGeometry {
  const mid = a.clone().lerp(b, 0.5);
  mid.y -= sag;
  return new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a.clone(), mid, b.clone()), 14, radius, 4, false);
}
