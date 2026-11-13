/**
 * Formas Llama: geometrías compartidas, chasis de las torres-deck, bandejas de proyecto (pila de vinilos y cajas) y
 * cables de audio. Inspo: reproductor de 1999, metal cepillado biselado + fósforo verde. El reproductor raíz vive en
 * `world-player.ts`; la piel animada de cada torre, en `world-tower.ts`.
 */
import type * as ThreeNs from 'three';
import { llamaKit, rand, spinners } from './world-tex.ts';

export { buildLlamaPlayer } from './world-player.ts';

type Three = typeof ThreeNs;

export interface LlamaGeos {
  chassis: ThreeNs.BufferGeometry;
  lcd: ThreeNs.BufferGeometry;
  bar: ThreeNs.BufferGeometry;
  knob: ThreeNs.BufferGeometry;
  /** Vinilo con surcos y etiqueta en relieve (eje Y). */
  disc: ThreeNs.BufferGeometry;
  cable: ThreeNs.BufferGeometry;
  /** Materiales de la bandeja (vinilo con textura, plástico oscuro, LED y cajas de colores). */
  vinyl: ThreeNs.Material;
  dark: ThreeNs.Material;
  led: ThreeNs.Material;
  cases: ThreeNs.Material[];
}

const CASE_COLORS = [0x2f6f5a, 0x8a5a2a, 0x3a4f86, 0x7a3a56, 0x5a6a2a];
/** Perfil (radio, altura) del vinilo: borde, surcos y cubo central. */
const DISC_PROFILE: [number, number][] = [
  [0.02, 0], [0.5, 0], [0.5, 0.06], [0.47, 0.065], [0.4, 0.05], [0.36, 0.065], [0.3, 0.05], [0.26, 0.065], [0.2, 0.05],
  [0.17, 0.09], [0.1, 0.09], [0.1, 0.07], [0.02, 0.1],
];

/** Geometrías y materiales compartidos del paisaje Llama. */
export function createLlamaGeos(THREE: Three, own: <T extends { dispose(): void }>(o: T) => T): LlamaGeos {
  const kit = llamaKit(THREE);
  return {
    chassis: own(new THREE.BoxGeometry(1, 1, 1)),
    lcd: own(new THREE.BoxGeometry(1, 1, 1)),
    bar: own(new THREE.BoxGeometry(1, 1, 1)),
    knob: own(new THREE.CylinderGeometry(0.5, 0.5, 1, 14)),
    disc: own(new THREE.LatheGeometry(DISC_PROFILE.map(([r, y]) => new THREE.Vector2(r, y - 0.03)), 28)),
    cable: own(new THREE.BoxGeometry(1, 1, 1)),
    vinyl: own(new THREE.MeshLambertMaterial({ map: kit.disc })),
    dark: own(new THREE.MeshLambertMaterial({ color: 0x10171b })),
    led: own(new THREE.MeshBasicMaterial({ color: 0x5af87f })),
    cases: CASE_COLORS.map((color) => own(new THREE.MeshLambertMaterial({ color }))),
  };
}

/**
 * Coloca el chasis de la torre-deck: base, caja, LCD arriba y barra VU lateral (`cap`).
 *
 * @param segs [base, chasis, lcd].
 * @param cap barra VU lateral (late con busy).
 * @param outline contorno de selección.
 * @param h altura del cuerpo de la torre.
 * @param off desplazamientos de fallo por pieza [x, y, z, rotZ].
 * @param eqLevel nivel 0..1 de la barra.
 */
export function layoutLlamaDeck(
  segs: ThreeNs.Mesh[],
  cap: ThreeNs.Mesh,
  outline: ThreeNs.Object3D,
  h: number,
  off: number[][],
  eqLevel = 0.5,
): void {
  const o0 = off[0] ?? [0, 0, 0, 0];
  const o1 = off[1] ?? [0, 0, 0, 0];
  const o2 = off[2] ?? [0, 0, 0, 0];
  const bodyH = Math.max(0.45, h * 0.7);
  const baseH = 0.1;

  segs[0].scale.set(1.25, baseH, 0.85);
  segs[0].position.set(o0[0], baseH / 2 + o0[1], o0[2]);
  segs[0].rotation.z = o0[3];

  segs[1].scale.set(1.15, bodyH, 0.7);
  segs[1].position.set(o1[0], baseH + bodyH / 2 + o1[1], o1[2]);
  segs[1].rotation.z = o1[3];

  const lcdH = Math.min(0.42, bodyH * 0.4);
  segs[2].scale.set(0.86, lcdH, 0.04);
  segs[2].position.set(o2[0], baseH + bodyH - lcdH / 2 - 0.09 + o2[1], 0.37 + o2[2]);
  segs[2].rotation.z = o2[3];

  const vuH = Math.min(bodyH * 0.5, 0.1 + eqLevel * 0.3);
  cap.scale.set(0.05, vuH, 0.05);
  cap.position.set(0.545 + o1[0], baseH + 0.08 + vuH / 2 + o1[1], 0.36 + o1[2]);
  cap.rotation.z = o1[3];

  outline.scale.set(1.2, bodyH + baseH + 0.06, 0.78);
  outline.position.set(0, (bodyH + baseH) / 2, 0);
}

/**
 * Bandeja de proyecto: platina metálica biselada con pila de vinilos (el de arriba gira), cajas de CD apoyadas,
 * pantallita y botones frontales.
 *
 * @param x centro X de la losa.
 * @param z centro Z de la losa.
 * @param w ancho de la losa.
 */
export function buildLlamaTray(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: LlamaGeos,
  metalMat: ThreeNs.Material,
  discMat: ThreeNs.Material,
  x: number,
  z: number,
  w: number,
): void {
  const kit = llamaKit(THREE);
  const tw = Math.max(1.4, w * 0.55);
  const add = (geo: ThreeNs.BufferGeometry, mat: ThreeNs.Material, px: number, py: number, pz: number, sx: number, sy: number, sz: number): ThreeNs.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x + px, py, z + pz);
    m.scale.set(sx, sy, sz);
    parent.add(m);
    return m;
  };
  add(geos.chassis, metalMat, 0, 0.1, 0, tw, 0.16, 0.85);
  add(geos.chassis, geos.dark, 0, 0.19, 0, tw - 0.1, 0.02, 0.75);
  for (const s of [-1, 1]) {
    add(geos.chassis, metalMat, 0, 0.2, s * 0.41, tw + 0.04, 0.05, 0.06);
    add(geos.knob, discMat, s * (tw / 2 - 0.06), 0.2, 0.41, 0.07, 0.07, 0.07);
  }
  const sx = tw / 2 - 0.28;
  add(kit.cyl, geos.dark, sx, 0.21, -0.2, 0.52, 0.03, 0.52);
  for (let i = 0; i < 4; i += 1) {
    const v = add(geos.disc, geos.vinyl, sx + (rand(i + x) - 0.5) * 0.04, 0.23 + i * 0.04, -0.2 + (rand(i + z) - 0.5) * 0.04, 0.5, 1, 0.5);
    v.rotation.y = rand(i * 3 + x) * 6;
    if (i === 3) spinners.push({ obj: v, speed: 1.1 });
  }
  add(kit.cyl, discMat, sx, 0.4, -0.2, 0.025, 0.28, 0.025);
  for (let i = 0; i < 6; i += 1) {
    const c = add(geos.chassis, geos.cases[Math.floor(rand(i + x * 3 + z) * geos.cases.length)], -tw / 2 + 0.17 + i * 0.075, 0.2 + 0.19, -0.3, 0.05, 0.38, 0.27);
    c.rotation.z = (i - 2.5) * 0.045;
    add(geos.chassis, metalMat, -tw / 2 + 0.17 + i * 0.075, 0.2 + 0.19, -0.165, 0.045, 0.34, 0.01).rotation.z = c.rotation.z;
  }
  add(geos.chassis, geos.dark, -0.2, 0.19, 0.43, 0.5, 0.1, 0.02);
  add(geos.chassis, geos.led, -0.2, 0.19, 0.442, 0.42, 0.018, 0.004);
  for (let i = 0; i < 3; i += 1) add(geos.chassis, geos.dark, 0.2 + i * 0.12, 0.19, 0.43, 0.08, 0.06, 0.04);
}

/** Cables de audio de reserva: pares paralelos ligeramente desplazados (los animados viven en `world-cables.ts`). */
export function llamaWireSegs(pts: readonly [number, number][]): number[] {
  const out: number[] = [];
  const offsets = [-0.04, 0.04];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    for (const dx of offsets) {
      out.push(x0 + dx, 0.05, z0, x1 + dx, 0.05, z1);
    }
  }
  return out;
}
