/**
 * Geometrías compartidas del faro-atalaya del Mundo Verbos (una por escena, no por torre): islote de rocas con noráis,
 * barril y cajón; cuerpo cónico de altura unidad; corona con galería, linterna y veleta; haz de luz cónico con degradado;
 * llama y ventana. Se cachean a nivel de módulo: liberar una geometría solo suelta su búfer de GPU, que three vuelve
 * a subir al usarla de nuevo, así que no hace falta registrarlas en `own`.
 */
import type * as ThreeNs from 'three';
import { createBuilder } from './world-geo.ts';

type Three = typeof ThreeNs;

/** Altura del islote, de la corona y radios del cuerpo. */
export const ROCK_H = 0.1;
export const TOP_H = 0.4;
export const BODY_R0 = 0.3;
export const BODY_R1 = 0.2;
/** Largo del haz de luz. */
export const BEAM_LEN = 1.9;
/** Altura del cristal de la linterna sobre el inicio de la corona. */
export const LAMP_Y = 0.13;

/** Geometrías del faro. */
export interface TowerKit {
  rocks: ThreeNs.BufferGeometry;
  body: ThreeNs.BufferGeometry;
  crown: ThreeNs.BufferGeometry;
  glass: ThreeNs.BufferGeometry;
  beam: ThreeNs.BufferGeometry;
  flame: ThreeNs.BufferGeometry;
  window: ThreeNs.BufferGeometry;
  deck: ThreeNs.BufferGeometry;
  ring: ThreeNs.BufferGeometry;
}

let cache: TowerKit | null = null;

/** Islote: plinto, rocas con musgo, noráis en las esquinas, puerta, barril y cajón. */
function rocksGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = createBuilder(THREE);
  b.cyl(0.38, 0.4, ROCK_H, 0, ROCK_H / 2, 0, 0x55557a, 14);
  const greys = [0x4a4a68, 0x5c5c80, 0x42425e, 0x66668a];
  for (let i = 0; i < 9; i += 1) {
    const a = (i / 9) * Math.PI * 2 + 0.3;
    const r = 0.36 + (i % 3) * 0.04;
    const s = 0.11 + (i % 4) * 0.025;
    b.geo(new THREE.IcosahedronGeometry(1, 0), Math.cos(a) * r, 0.05, Math.sin(a) * r, greys[i % 4], { scale: [s, s * 0.8, s], rot: [i, i * 2, 0] });
    if (i % 3 === 0) b.sphere(s * 0.7, Math.cos(a) * r, 0.05 + s * 0.55, Math.sin(a) * r, 0x3a6a4a, { scale: [1, 0.35, 1] }, 6);
  }
  for (const [x, z] of [[-0.62, -0.62], [0.62, -0.62], [-0.62, 0.62], [0.62, 0.62]]) {
    b.cyl(0.045, 0.055, 0.36, x, 0.18, z, 0x4a2c18, 7);
    b.sphere(0.058, x, 0.37, z, 0x5a3820, undefined, 7);
    b.cyl(0.062, 0.062, 0.03, x, 0.28, z, 0x2a2a3a, 7);
  }
  b.box(0.13, 0.17, 0.05, 0, ROCK_H + 0.085, BODY_R0 + 0.005, 0x2a1810);
  b.cyl(0.065, 0.065, 0.05, 0, ROCK_H + 0.17, BODY_R0 + 0.005, 0x2a1810, 8, { rot: [Math.PI / 2, 0, 0] });
  b.box(0.2, 0.025, 0.1, 0, ROCK_H + 0.0125, BODY_R0 + 0.08, 0x66668a);
  b.cyl(0.095, 0.095, 0.2, 0.46, 0.2, 0.44, 0x7a4a22, 10);
  for (const y of [0.13, 0.27]) b.cyl(0.1, 0.1, 0.022, 0.46, y, 0.44, 0x2a2a3a, 10);
  b.cyl(0.085, 0.085, 0.01, 0.46, 0.305, 0.44, 0x3a2410, 10);
  b.box(0.2, 0.17, 0.2, -0.46, 0.185, 0.46, 0x8a6038, { rot: [0, 0.4, 0] });
  b.box(0.21, 0.03, 0.04, -0.46, 0.19, 0.46, 0x4a2c18, { rot: [0, 0.4, 0] });
  b.box(0.04, 0.03, 0.21, -0.46, 0.19, 0.46, 0x4a2c18, { rot: [0, 0.4, 0] });
  return b.build();
}

/** Corona: galería con barandilla de hierro, pilares de la linterna, techo rojo, bola y veleta. */
function crownGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = createBuilder(THREE);
  b.cyl(0.34, 0.31, 0.05, 0, 0.025, 0, 0x2a2a3a, 14);
  b.cyl(0.3, 0.3, 0.012, 0, 0.056, 0, 0x4a4a5a, 14);
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2;
    b.cyl(0.011, 0.011, 0.11, Math.cos(a) * 0.31, 0.105, Math.sin(a) * 0.31, 0x4a4a5a, 4);
  }
  b.geo(new THREE.TorusGeometry(0.31, 0.012, 4, 20), 0, 0.16, 0, 0x6a6a7a, { rot: [Math.PI / 2, 0, 0] });
  b.cyl(0.19, 0.2, 0.04, 0, 0.07, 0, 0x3a2a1a, 12);
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2 + 0.26;
    b.cyl(0.013, 0.013, 0.17, Math.cos(a) * 0.155, 0.165, Math.sin(a) * 0.155, 0x2a2a3a, 4);
  }
  b.cyl(0.2, 0.18, 0.03, 0, 0.265, 0, 0x2a2a3a, 12);
  b.cyl(0.015, 0.22, 0.13, 0, 0.345, 0, 0xc93a30, 12);
  b.sphere(0.035, 0, 0.42, 0, 0xffd23e, undefined, 8);
  b.cyl(0.008, 0.008, 0.1, 0, 0.47, 0, 0x2a2a3a, 4);
  b.box(0.12, 0.028, 0.008, 0.03, 0.5, 0, 0xffea6e);
  return b.build();
}

/** Cono hueco con el vértice en el origen apuntando a +X y degradado de color (1 en el vértice, 0 en el borde). */
function beamGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const g = new THREE.ConeGeometry(0.34, BEAM_LEN, 12, 1, true);
  g.translate(0, -BEAM_LEN / 2, 0);
  g.rotateZ(Math.PI / 2);
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 1) {
    const k = Math.max(0, 1 - pos.getX(i) / BEAM_LEN) ** 1.6;
    col.set([k, k, k], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/**
 * Geometrías compartidas del faro.
 *
 * @param THREE módulo three.
 * @returns el juego de geometrías (se crea una vez y se reutiliza).
 */
export function towerKit(THREE: Three): TowerKit {
  if (cache) return cache;
  const body = new THREE.CylinderGeometry(BODY_R1, BODY_R0, 1, 16, 1, true);
  body.translate(0, 0.5, 0);
  const deck = new THREE.PlaneGeometry(1.46, 1.46);
  deck.rotateX(-Math.PI / 2);
  const ring = new THREE.PlaneGeometry(1, 1);
  ring.rotateX(-Math.PI / 2);
  cache = {
    rocks: rocksGeometry(THREE),
    body,
    crown: crownGeometry(THREE),
    glass: new THREE.CylinderGeometry(0.135, 0.145, 0.17, 12, 1, true),
    beam: beamGeometry(THREE),
    flame: new THREE.ConeGeometry(0.07, 0.24, 6),
    window: new THREE.BoxGeometry(0.07, 0.11, 0.03),
    deck,
    ring,
  };
  return cache;
}
