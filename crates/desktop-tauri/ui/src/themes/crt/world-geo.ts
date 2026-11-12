/**
 * Geometrías procedurales del Mundo CRT: carcasa de monitor con bisel y cuerpo trasero cónico, pedestal giratorio,
 * cristal abombado del tubo, accesorios (mandos, rejillas, antena), platos, disquetes y carretes.
 * Todo se construye por fusión de primitivas; sin assets y sin asignaciones por fotograma.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;

/** Ancho de la carcasa de un monitor. */
export const CRT_W = 1.2;
/** Ancho útil de la pantalla. */
export const CRT_SCREEN_W = 0.96;

/**
 * Fusiona geometrías (posición, normal y uv) en una sola sin índice.
 *
 * @param geos geometrías a unir; se liberan tras la fusión.
 * @returns geometría fusionada.
 */
export function mergeGeos(THREE: Three, geos: ThreeNs.BufferGeometry[]): ThreeNs.BufferGeometry {
  const flat = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const count = flat.reduce((n, g) => n + g.getAttribute('position').count, 0);
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  let at = 0;
  for (const g of flat) {
    const n = g.getAttribute('position').count;
    pos.set(g.getAttribute('position').array, at * 3);
    nor.set(g.getAttribute('normal').array, at * 3);
    const u = g.getAttribute('uv');
    if (u) uv.set(u.array, at * 2);
    at += n;
  }
  for (const g of geos) g.dispose();
  for (const g of flat) g.dispose();
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}

/** Caja de `w×h×d` centrada en (x, y, z). */
export function boxAt(THREE: Three, w: number, h: number, d: number, x: number, y: number, z: number): ThreeNs.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

/** Cilindro con eje en Z (frente del monitor) en (x, y, z). */
export function drumAt(THREE: Three, r: number, len: number, x: number, y: number, z: number, seg = 14, rTop = r): ThreeNs.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, r, len, seg);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

/** Pedestal giratorio: base ancha, cuello y plato superior (altura unidad en Y). */
export function standGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const prof: [number, number][] = [
    [0.52, 0], [0.52, 0.06], [0.46, 0.12], [0.22, 0.2], [0.17, 0.3], [0.17, 0.82], [0.3, 0.88], [0.4, 0.94], [0.4, 1],
  ];
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 20);
  g.computeVertexNormals();
  return g;
}

/**
 * Carcasa: bloque frontal con marco lateral y cuerpo trasero cónico. Altura unidad en Y (se escala por torre).
 * El frente queda en z = 0.46.
 */
export function chassisGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const rear = new THREE.BoxGeometry(CRT_W, 1, 0.6, 1, 1, 1);
  const p = rear.getAttribute('position');
  for (let i = 0; i < p.count; i += 1) {
    if (p.getZ(i) < 0) {
      p.setX(i, p.getX(i) * 0.66);
      p.setY(i, p.getY(i) * 0.86);
    }
  }
  rear.translate(0, 0, -0.22);
  const parts = [
    rear,
    boxAt(THREE, CRT_W, 1, 0.38, 0, 0, 0.27),
    boxAt(THREE, 0.1, 1.02, 0.06, -(CRT_W - 0.1) / 2, 0, 0.45),
    boxAt(THREE, 0.1, 1.02, 0.06, (CRT_W - 0.1) / 2, 0, 0.45),
    boxAt(THREE, 0.5, 0.98, 0.04, -0.44, 0, -0.47),
  ];
  rear.computeVertexNormals();
  return mergeGeos(THREE, parts);
}

/** Cristal del tubo: plano 1×1 abombado hacia delante (máx. 0.05 en el centro, 0 en los bordes). */
export function glassGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1, 14, 14);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i += 1) {
    const x = p.getX(i) * 2;
    const y = p.getY(i) * 2;
    p.setZ(i, 0.05 * (1 - 0.5 * (x * x + y * y) * 0.5) * (1 - Math.abs(x * y) * 0.2));
  }
  g.computeVertexNormals();
  return g;
}

/** Accesorios del borde inferior del bisel (origen en el borde inferior del chasis): mandos, botones, rejilla y marca. */
export function bezelBottomGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const parts: ThreeNs.BufferGeometry[] = [
    boxAt(THREE, CRT_SCREEN_W + 0.06, 0.02, 0.06, 0, 0.26, 0.45),
    boxAt(THREE, 0.34, 0.1, 0.02, -0.28, 0.13, 0.47),
    drumAt(THREE, 0.05, 0.06, 0.12, 0.13, 0.49),
    drumAt(THREE, 0.05, 0.06, 0.26, 0.13, 0.49),
    drumAt(THREE, 0.062, 0.03, 0.12, 0.13, 0.47, 14, 0.062),
    boxAt(THREE, 0.1, 0.045, 0.04, 0.42, 0.13, 0.48),
  ];
  for (let i = 0; i < 5; i += 1) parts.push(boxAt(THREE, 0.012, 0.08, 0.02, 0.5 + i * 0.027, 0.13, 0.47));
  return mergeGeos(THREE, parts);
}

/** Accesorios superiores (origen en el borde superior del chasis): rejillas de ventilación, asa y antena. */
export function bezelTopGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const parts: ThreeNs.BufferGeometry[] = [boxAt(THREE, CRT_SCREEN_W + 0.06, 0.02, 0.06, 0, -0.1, 0.45)];
  for (let i = 0; i < 7; i += 1) parts.push(boxAt(THREE, 0.7, 0.012, 0.026, 0, 0.006, 0.12 + i * 0.045));
  parts.push(
    boxAt(THREE, 0.04, 0.12, 0.04, -0.4, 0.05, -0.2),
    boxAt(THREE, 0.04, 0.12, 0.04, 0.4, 0.05, -0.2),
    boxAt(THREE, 0.84, 0.035, 0.05, 0, 0.12, -0.2),
  );
  const ear = (sx: number): ThreeNs.BufferGeometry => {
    const g = new THREE.CylinderGeometry(0.008, 0.012, 0.5, 5);
    g.rotateZ(-sx * 0.42);
    g.translate(sx * 0.18, 0.25, -0.05);
    return g;
  };
  parts.push(ear(-1), ear(1), boxAt(THREE, 0.12, 0.03, 0.1, 0, 0.012, -0.05));
  return mergeGeos(THREE, parts);
}

/** Plato de disco duro: platter, buje y brazo (altura 0.08). */
export function diskGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const plate = new THREE.CylinderGeometry(0.45, 0.45, 0.06, 28);
  const hub = new THREE.CylinderGeometry(0.12, 0.12, 0.1, 12);
  const rim = new THREE.CylinderGeometry(0.47, 0.47, 0.02, 28);
  rim.translate(0, -0.015, 0);
  const arm = boxAt(THREE, 0.38, 0.015, 0.04, 0.22, 0.05, 0);
  return mergeGeos(THREE, [plate, hub, rim, arm]);
}

/** Disquete: sobre, ventana metálica y etiqueta (caja unidad: 1×1×1 en escala de la escena). */
export function floppyGeometry(THREE: Three): ThreeNs.BufferGeometry {
  return mergeGeos(THREE, [
    boxAt(THREE, 1, 0.5, 1, 0, 0, 0),
    boxAt(THREE, 0.5, 0.56, 0.28, 0.1, 0, -0.36),
    boxAt(THREE, 0.62, 0.56, 0.34, 0, 0, 0.3),
    boxAt(THREE, 0.1, 0.56, 0.1, 0.4, 0, -0.4),
  ]);
}

/** Carrete de cinta: dos bridas y buje con radios (eje Y, altura 0.05). */
export function reelGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const parts: ThreeNs.BufferGeometry[] = [];
  for (const y of [-0.016, 0.016]) {
    const f = new THREE.CylinderGeometry(0.5, 0.5, 0.01, 22);
    f.translate(0, y, 0);
    parts.push(f);
  }
  parts.push(new THREE.CylinderGeometry(0.16, 0.16, 0.05, 10));
  for (let i = 0; i < 3; i += 1) {
    const s = boxAt(THREE, 0.9, 0.02, 0.07, 0, 0.012, 0);
    s.rotateY((i * Math.PI) / 3);
    parts.push(s);
  }
  return mergeGeos(THREE, parts);
}
