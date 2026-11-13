/**
 * Utilidades compartidas del Mundo Manivela: tipos, azar determinista y formas planas (engranajes, cartucho) de 1 bit.
 */
import type * as ThreeNs from 'three';

export type Three = typeof ThreeNs;
export type Own = <T extends { dispose(): void }>(o: T) => T;

export const TAU = Math.PI * 2;

/**
 * Pseudoaleatorio determinista.
 *
 * @param i semilla numérica.
 * @returns valor en [0, 1).
 */
export function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

export type Vec3 = readonly [number, number, number];

/**
 * Crea una malla escalada y colocada, y la añade al padre.
 *
 * @param s escala [x, y, z].
 * @param p posición [x, y, z].
 * @returns la malla creada.
 */
export function part(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geo: ThreeNs.BufferGeometry,
  mat: ThreeNs.Material,
  s: Vec3,
  p: Vec3,
): ThreeNs.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(s[0], s[1], s[2]);
  m.position.set(p[0], p[1], p[2]);
  parent.add(m);
  return m;
}

/**
 * Contorno de un engranaje: dientes trapezoidales y agujero central.
 *
 * @param teeth número de dientes.
 * @param r radio exterior.
 * @param hole radio del agujero (0 = macizo).
 * @returns forma lista para extruir.
 */
export function gearShape(THREE: Three, teeth: number, r = 1, hole = 0.3): ThreeNs.Shape {
  const shape = new THREE.Shape();
  const d = TAU / teeth;
  const pts: readonly [number, number][] = [[0, 0.8], [0.15, 1], [0.45, 1], [0.6, 0.8]];
  for (let i = 0; i < teeth; i += 1) {
    pts.forEach(([f, k], n) => {
      const a = (i + f) * d;
      if (i === 0 && n === 0) shape.moveTo(Math.cos(a) * k * r, Math.sin(a) * k * r);
      else shape.lineTo(Math.cos(a) * k * r, Math.sin(a) * k * r);
    });
  }
  if (hole > 0) {
    const h = new THREE.Path();
    h.absarc(0, 0, hole, 0, TAU, true);
    shape.holes.push(h);
  }
  return shape;
}

/**
 * Engranaje extruido de radio 1 centrado en el origen.
 *
 * @param teeth número de dientes.
 * @param depth grosor.
 */
export function gearGeometry(THREE: Three, teeth: number, depth = 0.05): ThreeNs.ExtrudeGeometry {
  const geo = new THREE.ExtrudeGeometry(gearShape(THREE, teeth), { depth, bevelEnabled: false });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

/** Rectángulo plano [x0, x1] x [y0, y1] como forma extruible. */
function rectShape(THREE: Three, x0: number, y0: number, x1: number, y1: number): ThreeNs.Shape {
  const s = new THREE.Shape();
  s.moveTo(x0, y0);
  s.lineTo(x1, y0);
  s.lineTo(x1, y1);
  s.lineTo(x0, y1);
  return s;
}

/** Manivela unitaria: engranaje de 10 dientes con brazo de longitud 1 (de -0.5 a 0.5), eje en Z. */
export function crankGeometry(THREE: Three): ThreeNs.ExtrudeGeometry {
  const geo = new THREE.ExtrudeGeometry(
    [
      gearShape(THREE, 10, 0.3, 0.09),
      rectShape(THREE, 0.2, -0.06, 0.5, 0.06),
      rectShape(THREE, -0.5, -0.06, -0.2, 0.06),
    ],
    { depth: 0.12, bevelEnabled: false },
  );
  geo.translate(0, 0, -0.06);
  return geo;
}

/** Cartucho unitario (1 x 1 x 1, eje Z de grosor) con esquinas superiores achaflanadas. */
export function cartGeometry(THREE: Three): ThreeNs.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.5, -0.5);
  s.lineTo(0.5, -0.5);
  s.lineTo(0.5, 0.28);
  s.lineTo(0.34, 0.5);
  s.lineTo(-0.34, 0.5);
  s.lineTo(-0.5, 0.28);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false });
  geo.translate(0, 0, -0.5);
  return geo;
}
