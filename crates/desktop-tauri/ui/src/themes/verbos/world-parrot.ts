/**
 * Loro del Mundo Verbos: cuerpo rojo con cola de plumas y pico amarillo, y un ala azul y amarilla que se articula en
 * el hombro (el ala izquierda es la derecha con escala Z negativa). Mira hacia +X. Lo usan la taberna (posado) y la
 * atmósfera (en vuelo). Geometrías compartidas a nivel de módulo, como las del faro.
 */
import type * as ThreeNs from 'three';
import { createBuilder } from './world-geo.ts';

type Three = typeof ThreeNs;

/** Piezas del loro. */
export interface ParrotKit {
  body: ThreeNs.BufferGeometry;
  wing: ThreeNs.BufferGeometry;
}

let cache: ParrotKit | null = null;

/** Cuerpo: panza, pecho claro, cabeza con pico, ojo, cresta y cola. */
function bodyGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = createBuilder(THREE);
  b.sphere(0.07, 0, 0, 0, 0xe04a3c, { scale: [1.35, 1, 0.9] }, 8);
  b.sphere(0.05, 0.03, -0.025, 0, 0xf19a2e, { scale: [1.1, 0.9, 0.8] }, 6);
  b.sphere(0.05, 0.105, 0.045, 0, 0xe04a3c, undefined, 8);
  b.cyl(0.0, 0.024, 0.06, 0.16, 0.04, 0, 0xf7d23e, 6, { rot: [0, 0, -Math.PI / 2 - 0.5] });
  b.sphere(0.012, 0.125, 0.065, 0.034, 0xffffff, undefined, 5);
  b.sphere(0.006, 0.131, 0.065, 0.04, 0x15131f, undefined, 4);
  b.sphere(0.012, 0.125, 0.065, -0.034, 0xffffff, undefined, 5);
  b.sphere(0.006, 0.131, 0.065, -0.04, 0x15131f, undefined, 4);
  b.box(0.04, 0.02, 0.02, 0.1, 0.105, 0, 0xf7d23e, { rot: [0, 0, 0.5] });
  b.box(0.2, 0.014, 0.034, -0.17, -0.02, 0, 0x3d7bf0, { rot: [0, 0, 0.12] });
  b.box(0.2, 0.014, 0.034, -0.17, -0.025, 0.03, 0xe04a3c, { rot: [0, 0.12, 0.12] });
  b.box(0.2, 0.014, 0.034, -0.17, -0.025, -0.03, 0x6ef278, { rot: [0, -0.12, 0.12] });
  return b.build();
}

/** Ala derecha: tres plumas escalonadas, la primera azul y la punta amarilla, con el hombro en el origen. */
function wingGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = createBuilder(THREE);
  b.box(0.15, 0.012, 0.09, -0.02, 0, 0.05, 0x3d7bf0);
  b.box(0.17, 0.012, 0.08, -0.04, -0.002, 0.13, 0x2a4fb5);
  b.box(0.1, 0.012, 0.07, -0.07, -0.004, 0.2, 0xf7d23e);
  return b.build();
}

/**
 * Geometrías del loro.
 *
 * @param THREE módulo three.
 * @returns cuerpo y ala (se crean una vez).
 */
export function parrotKit(THREE: Three): ParrotKit {
  if (!cache) cache = { body: bodyGeometry(THREE), wing: wingGeometry(THREE) };
  return cache;
}

/** Loro montado: grupo con cuerpo y las dos alas articuladas. */
export interface Parrot {
  group: ThreeNs.Group;
  right: ThreeNs.Mesh;
  left: ThreeNs.Mesh;
}

/**
 * Monta un loro con un material de color por vértice compartido.
 *
 * @param THREE módulo three.
 * @param mat material con `vertexColors`.
 * @returns grupo y alas para animar con `rotation.x`.
 */
export function buildParrot(THREE: Three, mat: ThreeNs.Material): Parrot {
  const kit = parrotKit(THREE);
  const group = new THREE.Group();
  const right = new THREE.Mesh(kit.wing, mat);
  const left = new THREE.Mesh(kit.wing, mat);
  left.scale.z = -1;
  right.position.set(0.02, 0.03, 0.05);
  left.position.set(0.02, 0.03, -0.05);
  group.add(new THREE.Mesh(kit.body, mat), right, left);
  return { group, right, left };
}
